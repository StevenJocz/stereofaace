import { and, eq } from "drizzle-orm";
import type { Db } from "@/lib/db";
import type { SessionUser } from "@/modules/users/auth";
import { publish, subscribe, type HubEvent } from "./hub";
import { viewerOf } from "./http";
import { getRoom, openRoom } from "./rooms";
import { DomainError } from "@/lib/errors";
import { chatPowers, userIdOfClient } from "./roles";
import { blockedIds } from "./blocks";
import type { Guest } from "./guests";
import { ipHash, isIpMuted } from "./ip-mutes";
import { connectionsOf, countByRoom, join, MAX_ROOM_USERS, peopleIn, roomFullFor, welcomeName } from "./presence";
import { chatMembers, chatMutes, roomMembers } from "./schema";
import { getChatConfig, getSpeakersOnly, listMessages, listRemoved, type PublicMessage } from "./service";
import { replayFor } from "./replay-store";

const PING_MS = 25_000;
const MAX_PER_IP = 10;
const MAX_TOTAL = 500;
/** Tope de mensajes perdidos que se reenvían; con más, se empieza de nuevo por los últimos. */
const MAX_REPLAY = 1000;
/** La lista de conectados se reenvía como mucho una vez en este tiempo. */
const PRESENCE_MS = 5000;

const g = globalThis as unknown as { __sfChatConns?: { total: number; byIp: Map<string, number> } };
const conns = (g.__sfChatConns ??= { total: 0, byIp: new Map<string, number>() });

async function meOf(db: Db, user: SessionUser | null, roomId: string, guest: Guest | null = null, ip?: string) {
  const ipMuted = ip ? await isIpMuted(db, ipHash(ip), new Date()) : false;
  const viewer = await viewerOf(db, user, guest);
  if (!user && guest) {
    const [mute] = await db.select({ until: chatMutes.until }).from(chatMutes).where(eq(chatMutes.clientId, guest.clientId));
    const blocked = ipMuted || (mute && mute.until.getTime() > Date.now()) ? ("muted" as const) : null;
    return { viewer: { signedIn: false, nickname: guest.nickname, guest: true }, me: { role: "member" as const, canModerate: false, canAnnounce: false, assignable: [], canSpeakRestricted: false, blocked }, clientId: guest.clientId };
  }
  if (!user) return { viewer: { signedIn: false, nickname: null }, me: null, clientId: null };
  const clientId = `u${user.id.replace(/-/g, "")}`;
  const [member] = await db.select({ bannedAt: chatMembers.bannedAt }).from(chatMembers).where(eq(chatMembers.userId, user.id));
  const [mute] = await db.select({ until: chatMutes.until }).from(chatMutes).where(eq(chatMutes.clientId, clientId));
  const [local] = await db.select({ bannedAt: roomMembers.bannedAt, mutedUntil: roomMembers.mutedUntil }).from(roomMembers).where(and(eq(roomMembers.conversationId, roomId), eq(roomMembers.userId, user.id)));
  const muted = [mute?.until, local?.mutedUntil].some((until) => until && until.getTime() > Date.now());
  const powers = await chatPowers(db, user, roomId);
  const blocked = member?.bannedAt || local?.bannedAt ? ("banned" as const) : muted || (ipMuted && !powers.canModerate) ? ("muted" as const) : null;
  return { viewer: { signedIn: viewer.signedIn, nickname: viewer.nickname }, me: { ...powers, blocked }, clientId };
}

async function replay(db: Db, roomId: string, after: number | undefined, clientId: string | undefined, viewerId: string | undefined) {
  const latest = async (reset: boolean) => ({ ...(await listMessages(db, { roomId, clientId, viewerId })), reset });
  if (after === undefined) return latest(false);
  const found: PublicMessage[] = [];
  // Se repiten unos pocos anteriores por si dos mensajes se guardaron en desorden; el navegador descarta duplicados.
  let cursor = Math.max(after - 10, 0);
  for (;;) {
    const page = await listMessages(db, { roomId, after: cursor, clientId, viewerId, limit: 100 });
    found.push(...page.messages);
    if (page.messages.length < 100) return { messages: found, last: page.last, hasMore: false, reset: false };
    if (found.length >= MAX_REPLAY) return latest(true);
    cursor = page.last;
  }
}

/** Flujo SSE de una sala: un «hello» con el estado y luego los avisos en vivo. */
const WELCOME_EVERY_MS = 60_000;
const gw = globalThis as unknown as { __sfWelcomed?: Map<string, number> };
const welcomed = (gw.__sfWelcomed ??= new Map<string, number>());
function shouldWelcome(key: string, now = Date.now()): boolean {
  for (const [k, at] of welcomed) if (now - at > WELCOME_EVERY_MS) welcomed.delete(k);
  if (welcomed.has(key)) return false;
  welcomed.set(key, now);
  return true;
}

export async function chatStream(db: Db, q: { after: number | undefined; user: SessionUser | null; guest?: Guest | null; ip: string; signal: AbortSignal; room?: string | null }): Promise<Response> {
  let roomId: string;
  try {
    roomId = (await getRoom(db, q.room || "general", { signedIn: q.user !== null })).id;
  } catch (error) {
    if (!(error instanceof DomainError)) throw error;
    return Response.json({ error: error.message, code: error.code }, { status: error.code === "auth_required" ? 401 : 404 });
  }
  // Sala llena: quien llega nuevo lo sabe por un aviso y no se queda conectado. El equipo de la sala siempre entra.
  const who = q.user?.id ?? q.guest?.clientId ?? q.ip;
  if (roomFullFor(roomId, who) && !(q.user && (await chatPowers(db, q.user, roomId)).canModerate)) {
    const body = `event: full\ndata: ${JSON.stringify({ max: MAX_ROOM_USERS })}\n\n`;
    return new Response(body, { headers: { "content-type": "text/event-stream; charset=utf-8", "cache-control": "no-cache, no-transform", "x-accel-buffering": "no" } });
  }
  const mine = conns.byIp.get(q.ip) ?? 0;
  if (mine >= MAX_PER_IP || conns.total >= MAX_TOTAL) return Response.json({ error: "Demasiadas conexiones al chat." }, { status: 429, headers: { "retry-after": "30" } });
  conns.byIp.set(q.ip, mine + 1);
  conns.total++;

  const encoder = new TextEncoder();
  let close = () => {};
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      let closed = false;
      const write = (text: string) => {
        if (closed) return;
        controller.enqueue(encoder.encode(text));
        // Un cliente que no lee acumularía memoria: se corta y volverá a conectar.
        if ((controller.desiredSize ?? 0) < -2000) close();
      };
      const send = (event: string, data: unknown, id?: number) => write(`${id === undefined ? "" : `id: ${id}\n`}event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);

      let clientId: string | null = null;
      // Se recuerda aquí para no consultar la base en cada mensaje por cada persona conectada.
      let enabled = false;
      let blocked = new Set<string>();
      let peopleAt = 0;
      let peopleTimer: ReturnType<typeof setTimeout> | undefined;
      const room = async () => {
        peopleAt = Date.now();
        return { people: await peopleIn(db, roomId, q.user?.id ?? null), online: countByRoom().get(roomId) ?? 0 };
      };
      const sendPeople = async () => {
        peopleTimer = undefined;
        if (!closed) send("presence", await room());
      };
      const handle = async (e: HubEvent) => {
        if (e.type === "blocks") {
          if (e.clientId === clientId) await hello(true);
          return;
        }
        if (e.type === "cameras") {
          const me = q.user?.id ?? q.guest?.clientId;
          if (me && e.userIds.includes(me)) send("cameras", {});
          return;
        }
        if (e.type === "buzz") {
          if (q.user?.id === e.toUserId && e.roomId === roomId) send("buzz", { name: e.fromName });
          return;
        }
        if (e.type !== "me" && e.roomId !== undefined && e.roomId !== roomId) return;
        if (e.type === "presence") {
          if (peopleTimer) return;
          const wait = peopleAt + PRESENCE_MS - Date.now();
          if (wait <= 0) await sendPeople();
          else peopleTimer = setTimeout(() => enqueue(sendPeople), wait);
        } else if (e.type === "message") {
          const author = userIdOfClient(e.clientId);
          if (enabled && !(author && blocked.has(author) && e.message.kind !== "announcement")) send("message", { ...e.message, mine: e.clientId === clientId }, e.message.id);
        } else if (e.type === "welcome") {
          if (enabled && !blocked.has(e.userId)) send("welcome", { name: e.name });
        } else if (e.type === "delete") send("delete", { id: e.id });
        else if (e.type === "state") {
          if (!(await openRoom(db, roomId, { signedIn: q.user !== null }))) {
            send("gone", {});
            return close();
          }
          const config = await getChatConfig(db);
          const reopened = config.enabled && !enabled;
          enabled = config.enabled;
          send("state", { config, speakersOnly: await getSpeakersOnly(db, roomId) });
          // Al encenderse el chat, quien ya estaba esperando recibe el historial.
          if (reopened) await hello();
        } else if (e.clientId === clientId) {
          const state = await meOf(db, q.user, roomId, q.guest ?? null, q.ip);
          send("me", { viewer: state.viewer, me: state.me });
        }
      };

      /** `reset`: se empieza de cero (por ejemplo, tras bloquear a alguien). */
      async function hello(reset = false) {
        blocked = new Set(q.user ? await blockedIds(db, q.user.id) : []);
        const state = await meOf(db, q.user, roomId, q.guest ?? null, q.ip);
        clientId = state.clientId;
        const [config, speakersOnly, removed] = await Promise.all([getChatConfig(db), getSpeakersOnly(db, roomId), listRemoved(db, roomId)]);
        enabled = config.enabled;
        const history = config.enabled ? await replay(db, roomId, reset ? undefined : q.after, clientId ?? undefined, q.user?.id) : { messages: [], hasMore: false, reset: false };
        send("hello", { messages: history.messages, hasMore: history.hasMore, reset: reset || history.reset, removed, config, speakersOnly, viewer: state.viewer, me: state.me, replay: config.enabled ? await replayFor(db, roomId) : null, ...(await room()) }, "last" in history ? history.last : undefined);
      }

      // Cola en serie: los avisos que lleguen mientras se prepara «hello» salen después y en orden.
      let queue: Promise<void> = Promise.resolve();
      const enqueue = (work: () => Promise<void>) => {
        queue = queue.then(work).catch((error) => {
          console.error("[chat] flujo", error);
          close();
        });
      };

      const timers: { ping?: ReturnType<typeof setInterval> } = {};
      let unsubscribe = () => {};
      let leave = () => {};
      close = () => {
        if (closed) return;
        closed = true;
        unsubscribe();
        leave();
        publish({ type: "presence", roomId });
        clearTimeout(peopleTimer);
        clearInterval(timers.ping);
        const left = (conns.byIp.get(q.ip) ?? 1) - 1;
        if (left > 0) conns.byIp.set(q.ip, left);
        else conns.byIp.delete(q.ip);
        conns.total--;
        try {
          controller.close();
        } catch {
          /* ya estaba cerrado */
        }
      };

      if (q.signal.aborted) return close();
      q.signal.addEventListener("abort", () => close());
      // Suscribirse ANTES de leer la base: así no se pierde nada de lo que ocurra entre medias.
      unsubscribe = subscribe((e) => enqueue(() => handle(e)));
      enqueue(() => hello());
      const key = q.user?.id ?? q.guest?.clientId ?? q.ip;
      leave = join(roomId, key, q.user?.id ?? null);
      publish({ type: "presence", roomId });
      // Bienvenida: solo la primera conexión de una cuenta a la sala, y no más de una vez por minuto.
      if ((q.user || q.guest) && connectionsOf(roomId, key) === 1 && shouldWelcome(`${roomId}:${key}`)) {
        enqueue(async () => {
          const name = q.user ? await welcomeName(db, q.user.id, roomId) : q.guest!.nickname;
          if (name && !closed) publish({ type: "welcome", roomId, name, userId: key });
        });
      }
      timers.ping = setInterval(() => write(": ping\n\n"), PING_MS);
    },
    cancel() {
      close();
    },
  });

  return new Response(stream, {
    headers: { "content-type": "text/event-stream; charset=utf-8", "cache-control": "no-cache, no-transform", "x-accel-buffering": "no" },
  });
}
