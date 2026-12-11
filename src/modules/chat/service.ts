import { randomUUID } from "node:crypto";
import { and, asc, desc, eq, gt, inArray, isNotNull, isNull, lt, notInArray, or } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "@/lib/db";
import { DomainError } from "@/lib/errors";
import { assertCan, type Actor } from "@/lib/rbac";
import { removeStoredMedia, storeBytesAtomically } from "@/modules/media/storage";
import { users } from "@/modules/users/schema";
import { recordAudit } from "@/modules/users/audit";
import { assertMaySanction, assertModerator, chatPowers, isRoomRole, userIdOfClient, type ChatPowers, type ChatRole } from "./roles";
import { siteSettings } from "@/modules/settings/schema";
import { gifByKey } from "./gifs";
import { MEDIA_ROOT } from "@/modules/media/service";
import { pruneRoomMessages } from "./retention";
import { stickerUsable } from "./stickers";
import { decodeStyle, encodeStyle, getStyle, type ChatStyle } from "./style";
import { isIpMuted, lastIpHash, muteIp, purgeIps, unmuteIp } from "./ip-mutes";
import { gifUsable } from "./user-gifs";
import { spaceProfiles } from "@/modules/spaces/schema";
import { blockedIds } from "./blocks";
import { GENERAL_ID } from "./conversations";
import { publish } from "./hub";
import { chatMedia, chatMembers, chatMutes, conversations, messages, roomMembers, songRequests } from "./schema";

const KEY = "chat";
const MAX_PENDING_PER_CLIENT = 3;

/* ───────────── Validación ───────────── */

const nickname = z.string().trim().regex(/^[\p{L}\p{N}][\p{L}\p{N}\p{M} _.'’-]{1,39}$/u, "El nombre tiene de 2 a 40 letras o números");
/** Enlaces y atajos de enlace: el chat no los admite (anti-spam). */
export const LINK = /(https?:\/\/|www\.|\b[a-z0-9-]+\.(com|net|org|co|io|me|ly|xyz|info|app|link|gl|cc|tv)\b|\bwa\.me\b|\bt\.me\b)/i;
const clean = (s: string) => s.replace(/\s+/g, " ").trim();

/** Largo máximo de un mensaje del chat. */
export const MAX_MESSAGE_CHARS = 200;

const messageSchema = z
  .object({
    nickname,
    text: z.string().optional(),
    gif: z.string().optional(),
    hasAttachment: z.boolean().optional(),
  })
  .transform((v) => ({ nickname: v.nickname, body: clean(v.text ?? ""), gif: v.gif ?? null, hasAttachment: v.hasAttachment === true }))
  .superRefine((v, ctx) => {
    if (v.gif !== null && !gifByKey(v.gif) && !/^u:[0-9a-f-]{36}$/i.test(v.gif)) ctx.addIssue({ code: "custom", path: ["gif"], message: "GIF no válido" });
    if (v.body === "" && v.gif === null && !v.hasAttachment) ctx.addIssue({ code: "custom", path: ["text"], message: "Escribe un mensaje" });
    if (v.body.length > MAX_MESSAGE_CHARS) ctx.addIssue({ code: "custom", path: ["text"], message: `Máximo ${MAX_MESSAGE_CHARS} caracteres` });
    if (LINK.test(v.body)) ctx.addIssue({ code: "custom", path: ["text"], message: "No se permiten enlaces en el chat" });
  })
  .transform((v) => ({ nickname: v.nickname, body: v.body === "" ? null : v.body, gif: v.gif }));

export function validateMessage(raw: { nickname: string; text?: string; gif?: string; hasAttachment?: boolean }) {
  return messageSchema.parse(raw);
}

const requestSchema = z
  .object({
    nickname,
    title: z.string().transform(clean).pipe(z.string().min(1, "Escribe el título").max(100, "Máximo 100 caracteres")),
    artist: z.string().optional().transform((v) => clean(v ?? "")).pipe(z.string().max(100, "Máximo 100 caracteres")),
    note: z.string().optional().transform((v) => clean(v ?? "")).pipe(z.string().max(100, "El comentario puede tener hasta 100 caracteres")),
  })
  .superRefine((v, ctx) => {
    if (LINK.test(v.title) || LINK.test(v.artist)) ctx.addIssue({ code: "custom", path: ["title"], message: "No se permiten enlaces" });
    if (LINK.test(v.note)) ctx.addIssue({ code: "custom", path: ["note"], message: "No se permiten enlaces en el comentario" });
  });

/* ───────────── Configuración (interruptores del equipo) ───────────── */

export type ChatConfig = { enabled: boolean; requestsEnabled: boolean };

export async function getChatConfig(db: Db): Promise<ChatConfig> {
  const [row] = await db.select().from(siteSettings).where(eq(siteSettings.key, KEY));
  const parsed = z.object({ enabled: z.boolean(), requestsEnabled: z.boolean() }).safeParse(row?.value);
  return parsed.success ? parsed.data : { enabled: false, requestsEnabled: false };
}

export async function saveChatConfig(db: Db, actor: Actor | null, cfg: ChatConfig): Promise<void> {
  assertCan(actor, "studio:update");
  const value = { enabled: Boolean(cfg.enabled), requestsEnabled: Boolean(cfg.requestsEnabled) };
  await db
    .insert(siteSettings)
    .values({ key: KEY, value, updatedBy: actor.id })
    .onConflictDoUpdate({ target: siteSettings.key, set: { value, updatedBy: actor.id } });
  publish({ type: "state" });
}

/** Poderes de la cuenta que escribe (leídos en el servidor), o nulo si no es una cuenta. */
async function accountOf(db: Db, userId: string | null | undefined, roomId: string = GENERAL_ID): Promise<{ id: string; powers: ChatPowers } | null> {
  if (!userId) return null;
  const [u] = await db.select({ id: users.id, role: users.role }).from(users).where(eq(users.id, userId));
  return u ? { id: u.id, powers: await chatPowers(db, u, roomId) } : null;
}

const badge = (p: ChatPowers | undefined): Exclude<ChatRole, "member"> | null => (p && p.role !== "member" ? p.role : null);

export async function getSpeakersOnly(db: Db, roomId: string = GENERAL_ID): Promise<boolean> {
  const [c] = await db.select({ v: conversations.speakersOnly }).from(conversations).where(eq(conversations.id, roomId));
  return c?.v ?? false;
}

export async function setSpeakersOnly(db: Db, actor: Actor | null, value: boolean, roomId: string = GENERAL_ID): Promise<void> {
  await assertModerator(db, actor, roomId);
  await db.update(conversations).set({ speakersOnly: value }).where(eq(conversations.id, roomId));
  await recordAudit(db, { userId: actor!.id, action: "chat.speakers_only", entity: "chat", entityId: roomId, diff: { value } });
  publish({ type: "state", roomId });
}

export async function assertNotMuted(db: Db, clientId: string, now: Date, roomId: string = GENERAL_ID) {
  const userId = userIdOfClient(clientId);
  if (userId) {
    const [member] = await db.select({ bannedAt: chatMembers.bannedAt }).from(chatMembers).where(eq(chatMembers.userId, userId));
    const [local] = await db.select({ bannedAt: roomMembers.bannedAt, mutedUntil: roomMembers.mutedUntil }).from(roomMembers).where(and(eq(roomMembers.conversationId, roomId), eq(roomMembers.userId, userId)));
    if (member?.bannedAt || local?.bannedAt) throw new DomainError("chat_banned", "Te expulsaron del chat.");
    if (local?.mutedUntil && local.mutedUntil.getTime() > now.getTime()) throw new DomainError("chat_muted", "El equipo silenció este chat para ti por un rato.");
  }
  const [m] = await db.select().from(chatMutes).where(eq(chatMutes.clientId, clientId));
  if (m && m.until.getTime() > now.getTime()) throw new DomainError("chat_muted", "El equipo silenció este chat para ti por un rato.");
}

/* ───────────── Anti-spam: el mismo mensaje repetido ───────────── */

/** Cuántas veces puede enviar alguien el mismo mensaje; el siguiente intento lo silencia. */
export const SPAM_MAX_REPEATS = 5;
/** Ventana en la que se cuentan las repeticiones. */
const SPAM_WINDOW_MS = 10 * 60_000;
/** Duración del silencio automático. */
export const SPAM_MUTE_MINUTES = 10;

/** «Hola  mundo!», «HOLA MUNDO» y «hola mundo...» son el mismo mensaje: sin mayúsculas, tildes, signos ni espacios de más. */
const sameText = (raw: string) => raw.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();

/**
 * Si quien escribe ya envió este mismo texto `SPAM_MAX_REPEATS` veces en los últimos minutos, lo silencia solo (en esta sala,
 * y por conexión) y rechaza el mensaje. Sin equipo de por medio: la sanción es automática y caduca sola.
 */
async function assertNotRepeating(db: Db, input: { clientId: string; userId?: string; ipHash?: string }, body: string | null, roomId: string, now: Date): Promise<void> {
  const key = body ? sameText(body) : "";
  if (!key) return;
  const rows = await db
    .select({ body: messages.body })
    .from(messages)
    .where(and(eq(messages.conversationId, roomId), eq(messages.clientId, input.clientId), isNotNull(messages.body), gt(messages.createdAt, new Date(now.getTime() - SPAM_WINDOW_MS))));
  if (rows.filter((r) => r.body && sameText(r.body) === key).length < SPAM_MAX_REPEATS) return;
  const until = new Date(now.getTime() + SPAM_MUTE_MINUTES * 60_000);
  if (input.userId) await db.insert(roomMembers).values({ conversationId: roomId, userId: input.userId, mutedUntil: until }).onConflictDoUpdate({ target: [roomMembers.conversationId, roomMembers.userId], set: { mutedUntil: until } });
  else await db.insert(chatMutes).values({ clientId: input.clientId, until, createdBy: null }).onConflictDoUpdate({ target: chatMutes.clientId, set: { until } });
  if (input.ipHash) await muteIp(db, input.ipHash, SPAM_MUTE_MINUTES, null, now);
  publish({ type: "me", clientId: input.clientId });
  throw new DomainError("chat_muted", `Te silenciamos ${SPAM_MUTE_MINUTES} minutos por repetir el mismo mensaje.`);
}

/* ───────────── Identidad: solo con cuenta ───────────── */

export type ChatIdentity = { clientId: string; nickname: string; verified: boolean };

/**
 * Escribir en el chat y pedir canciones exige tener cuenta. La identidad sale del servidor (nunca del navegador):
 * el `clientId` se deriva del id de la cuenta (así los silencios del equipo siguen a la persona) y el apodo es el
 * @usuario de su Space, o, si no tiene Space (personal del equipo), su nombre limpio. Un Space desactivado por moderación no puede escribir.
 */
export async function chatIdentity(db: Db, user: { id: string; name: string }): Promise<ChatIdentity> {
  const [p] = await db.select({ username: spaceProfiles.username, displayName: spaceProfiles.displayName, status: spaceProfiles.status, badge: spaceProfiles.badgeVerifiedAt }).from(spaceProfiles).where(eq(spaceProfiles.userId, user.id));
  if (p?.status === "disabled") throw new DomainError("chat_muted", "Tu cuenta está suspendida del chat.");
  // El nombre que se ve es el NOMBRE VISIBLE del Space (el que la persona eligió), sin caracteres raros; si no sirve, su @usuario.
  const tidy = (raw: string) => raw.replace(/[^\p{L}\p{N}\p{M} _.'’-]/gu, "").replace(/^[^\p{L}\p{N}]+/u, "").replace(/\s+/g, " ").trim().slice(0, 40);
  const shown = tidy(p?.displayName ?? "");
  const fallback = tidy(user.name);
  const nick = shown.length >= 2 ? shown : (p?.username ?? (fallback.length >= 2 ? fallback : "Oyente"));
  return { clientId: `u${user.id.replace(/-/g, "")}`, nickname: nick, verified: Boolean(p?.badge) };
}

/* ───────────── Mensajes ───────────── */

export type PublicMessage = { id: number; kind: "message" | "request" | "announcement"; role: Exclude<ChatRole, "member"> | null; nickname: string; verified: boolean; body: string | null; artist: string | null; note: string | null; gif: string | null; /** «yt:<id>» o «img|voice|draw:<id>» */ attachment: string | null; /** Escribió sin cuenta */ guest: boolean; /** Colores elegidos por quien lo escribió */ style: ChatStyle | null; at: string; mine: boolean };
export type AdminMessage = PublicMessage & { clientId: string };

export async function postMessage(
  db: Db,
  input: { clientId: string; nickname: string; text?: string; gif?: string; userId?: string; verified?: boolean; announce?: boolean; roomId?: string; ipHash?: string; attachment?: { kind: "yt"; videoId: string } | { kind: "sticker"; id: string } | { kind: "img" | "voice" | "draw"; bytes: Uint8Array; mime: string; root: string } },
  now: Date = new Date(),
): Promise<PublicMessage> {
  const cfg = await getChatConfig(db);
  if (!cfg.enabled) throw new DomainError("chat_off", "El chat está apagado en este momento.");
  const v = validateMessage({ ...input, hasAttachment: input.attachment !== undefined });
  const roomId = input.roomId ?? GENERAL_ID;
  const [room] = await db.select({ kind: conversations.kind, archivedAt: conversations.archivedAt }).from(conversations).where(eq(conversations.id, roomId));
  if (room?.kind !== "room" || room.archivedAt) throw new DomainError("not_found", "Esa sala no existe.");
  if (v.gif?.startsWith("u:") && !(await gifUsable(db, v.gif))) throw new DomainError("bad_gif", "Ese GIF ya no está disponible.");
  await assertNotMuted(db, input.clientId, now, roomId);
  const account = await accountOf(db, input.userId, roomId);
  // Silencio por conexión: lo evita quien recarga o cambia de nombre. El equipo no lo sufre aunque comparta red.
  if (input.ipHash && !account?.powers.canModerate && (await isIpMuted(db, input.ipHash, now))) throw new DomainError("chat_muted", "El equipo silenció este chat para ti por un rato.");
  if (input.announce && !account?.powers.canAnnounce) throw new DomainError("chat_forbidden", "No puedes publicar anuncios.");
  if (!account?.powers.canSpeakRestricted && (await getSpeakersOnly(db, roomId))) throw new DomainError("chat_restricted", "Ahora solo escriben los altavoces.");
  if (!account?.powers.canModerate) await assertNotRepeating(db, input, v.body, roomId, now);
  const style = account?.id ? await getStyle(db, account.id) : null;
  const att = input.attachment;
  if (att?.kind === "yt" && !/^[\w-]{11}$/.test(att.videoId)) throw new DomainError("bad_media", "Ese video de YouTube no es válido.");
  if (att?.kind === "sticker" && !(await stickerUsable(db, att.id))) throw new DomainError("bad_media", "Ese sticker ya no está disponible.");
  const file = att && att.kind !== "yt" && att.kind !== "sticker" ? att : null;
  const mediaId = file ? randomUUID() : null;
  const attachment = att?.kind === "yt" ? `yt:${att.videoId}` : att?.kind === "sticker" ? `sticker:${att.id}` : file ? `${file.kind}:${mediaId}` : null;
  if (file) await storeBytesAtomically(file.root, mediaId!, file.bytes);
  try {
    const [row] = await db.transaction(async (tx) => {
      if (file) await tx.insert(chatMedia).values({ id: mediaId!, conversationId: roomId, authorId: account?.id, kind: file.kind, mime: file.mime, bytes: file.bytes.byteLength, createdAt: now });
      return tx
        .insert(messages)
        .values({ conversationId: roomId, authorId: account?.id, authorRole: badge(account?.powers), kind: input.announce ? "announcement" : "message", clientId: input.clientId, nickname: v.nickname, verified: input.verified === true, body: v.body, gif: v.gif, attachment, ipHash: input.ipHash ?? null, style: encodeStyle(style), createdAt: now })
        .returning();
    });
    publish({ type: "message", roomId, message: toPublic(row, false), clientId: row.clientId });
    void purgeIps(db, now, false).catch(() => undefined);
    await pruneRoomMessages(db, roomId, file?.root ?? MEDIA_ROOT).catch(() => undefined);
    return toPublic(row, true);
  } catch (error) {
    if (file) await removeStoredMedia(file.root, mediaId!).catch(() => undefined);
    throw error;
  }
}

type MessageRow = typeof messages.$inferSelect;
const toPublic = (r: MessageRow, mine: boolean): PublicMessage => ({
  id: r.seq,
  kind: r.kind === "request" || r.kind === "announcement" ? r.kind : "message",
  role: r.authorRole === "admin" || isRoomRole(r.authorRole) ? r.authorRole : null,
  nickname: r.nickname,
  verified: r.verified,
  body: r.body,
  artist: r.artist,
  note: r.note,
  gif: r.gif,
  attachment: r.attachment,
  guest: /^g[0-9a-f]{32}$/.test(r.clientId),
  style: decodeStyle(r.style),
  at: r.createdAt.toISOString(),
  mine,
});

/** Solo mensajes de salas: grupos y privados no se moderan ni se tocan desde aquí. */
const inARoom = (db: Db) => inArray(messages.conversationId, db.select({ id: conversations.id }).from(conversations).where(eq(conversations.kind, "room")));

type ListQ = { after?: number; before?: number; clientId?: string; limit?: number; roomId?: string; viewerId?: string };

/** Sin cursor o con `before`: los últimos N (y si quedan anteriores). Con `after`: lo nuevo en orden. */
async function loadMessages(db: Db, q: ListQ) {
  const limit = Math.min(Math.max(q.limit ?? 50, 1), 100);
  const blocked = q.viewerId ? await blockedIds(db, q.viewerId) : [];
  // Lo de las personas bloqueadas no sale de la base (los anuncios sí).
  const visible = blocked.length ? or(isNull(messages.authorId), notInArray(messages.authorId, blocked), eq(messages.kind, "announcement")) : undefined;
  const base = and(eq(messages.conversationId, q.roomId ?? GENERAL_ID), isNull(messages.deletedAt), visible);
  if (q.after !== undefined) {
    const rows = await db.select().from(messages).where(and(base, gt(messages.seq, q.after))).orderBy(asc(messages.seq)).limit(limit);
    return { rows, hasMore: false };
  }
  const older = q.before !== undefined ? lt(messages.seq, q.before) : undefined;
  const rows = await db.select().from(messages).where(and(base, older)).orderBy(desc(messages.seq)).limit(limit + 1);
  return { rows: rows.slice(0, limit).reverse(), hasMore: rows.length > limit };
}

/** Lectura pública: nunca incluye el identificador de nadie; solo si el mensaje es del propio navegador. */
export async function listMessages(db: Db, q: ListQ): Promise<{ messages: PublicMessage[]; last: number; hasMore: boolean }> {
  const { rows, hasMore } = await loadMessages(db, q);
  return {
    hasMore,
    messages: rows.map((r) => toPublic(r, q.clientId !== undefined && r.clientId === q.clientId)),
    last: rows.at(-1)?.seq ?? q.after ?? 0,
  };
}

/** Lectura del equipo: incluye el identificador para poder silenciar. */
export async function listMessagesAdmin(db: Db, actor: Actor | null, q: ListQ): Promise<{ messages: AdminMessage[]; last: number }> {
  assertCan(actor, "studio:update");
  const { rows } = await loadMessages(db, q);
  return {
    messages: rows.map((r) => ({ ...toPublic(r, false), clientId: r.clientId })),
    last: rows.at(-1)?.seq ?? q.after ?? 0,
  };
}

export async function deleteMessage(db: Db, actor: Actor | null, seq: number): Promise<void> {
  const [found] = await db.select({ roomId: messages.conversationId }).from(messages).where(and(eq(messages.seq, seq), inARoom(db)));
  await assertModerator(db, actor, found?.roomId ?? GENERAL_ID);
  const [gone] = await db.update(messages).set({ deletedAt: new Date() }).where(and(eq(messages.seq, seq), inARoom(db))).returning({ roomId: messages.conversationId });
  if (gone) publish({ type: "delete", roomId: gone.roomId, id: seq });
  await recordAudit(db, { userId: actor!.id, action: "chat.delete", entity: "chat", entityId: String(seq) });
}

/** Silencia en una sala por `minutes` minutos; 0 levanta el silencio. */
export async function muteClient(db: Db, actor: Actor | null, clientId: string, minutes: number, now: Date = new Date(), roomId: string = GENERAL_ID, ipHash?: string | null): Promise<void> {
  const mine = await assertModerator(db, actor, roomId);
  const userId = userIdOfClient(clientId);
  if (!clientId || clientId.length > 80) throw new DomainError("bad_client", "Identificador no válido.");
  if (minutes <= 0) {
    if (userId === actor!.id) throw new DomainError("chat_protected", "No puedes levantar tu propia sanción.");
    if (userId) await db.update(roomMembers).set({ mutedUntil: null }).where(and(eq(roomMembers.conversationId, roomId), eq(roomMembers.userId, userId)));
    // Los silencios antiguos valen en todas las salas: solo los levanta General o un administrador.
    if (roomId === GENERAL_ID || mine.role === "admin") await db.delete(chatMutes).where(eq(chatMutes.clientId, clientId));
    const ip = ipHash ?? (await lastIpHash(db, clientId));
    if (ip) await unmuteIp(db, ip);
    await recordAudit(db, { userId: actor!.id, action: "chat.unmute", entity: "chat", entityId: clientId });
    publish({ type: "me", clientId });
    return;
  }
  await assertMaySanction(db, actor, userId, roomId);
  const until = new Date(now.getTime() + Math.min(minutes, 60 * 24 * 30) * 60_000);
  if (userId) {
    await db.insert(roomMembers).values({ conversationId: roomId, userId, mutedUntil: until }).onConflictDoUpdate({ target: [roomMembers.conversationId, roomMembers.userId], set: { mutedUntil: until } });
  } else {
    await db.insert(chatMutes).values({ clientId, until, createdBy: actor!.id }).onConflictDoUpdate({ target: chatMutes.clientId, set: { until, createdBy: actor!.id } });
  }
  if (ipHash) await muteIp(db, ipHash, minutes, actor!.id, now);
  await recordAudit(db, { userId: actor!.id, action: "chat.mute", entity: "chat", entityId: clientId, diff: { minutes, byConnection: Boolean(ipHash) } });
  publish({ type: "me", clientId });
}

/* ───────────── Pedidos de canciones ───────────── */

export type RequestStatus = "pending" | "played" | "rejected";
export type PublicRequest = { id: string; nickname: string; title: string; artist: string | null; note: string | null; status: RequestStatus; at: string; mine: boolean };
export type AdminRequest = Omit<PublicRequest, "mine"> & { createdAt: string };

export async function createRequest(
  db: Db,
  input: { clientId: string; nickname: string; title: string; artist?: string; note?: string },
  now: Date = new Date(),
): Promise<{ id: string; duplicate: boolean }> {
  const cfg = await getChatConfig(db);
  if (!cfg.requestsEnabled) throw new DomainError("requests_off", "Los pedidos de canciones están cerrados por ahora.");
  const v = requestSchema.parse(input);
  await assertNotMuted(db, input.clientId, now);

  const mine = await db.select().from(songRequests).where(and(eq(songRequests.clientId, input.clientId), eq(songRequests.status, "pending")));
  const same = mine.find((r) => r.title.toLowerCase() === v.title.toLowerCase() && (r.artist ?? "").toLowerCase() === v.artist.toLowerCase());
  if (same) return { id: same.id, duplicate: true };
  if (mine.length >= MAX_PENDING_PER_CLIENT) throw new DomainError("request_limit", `Ya tienes ${MAX_PENDING_PER_CLIENT} pedidos esperando. Espera a que suenen.`);

  const [row] = await db
    .insert(songRequests)
    .values({ clientId: input.clientId, nickname: v.nickname, title: v.title, artist: v.artist || null, note: v.note || null, createdAt: now })
    .returning({ id: songRequests.id });
  // Tarjeta en el chat: «Fulano pidió Título — Artista» (solo si el chat está abierto y esa persona puede escribir ahora).
  const account = await accountOf(db, userIdOfClient(input.clientId));
  if (cfg.enabled && (account?.powers.canSpeakRestricted || !(await getSpeakersOnly(db)))) {
    const [card] = await db.insert(messages).values({ conversationId: GENERAL_ID, authorId: account?.id, authorRole: badge(account?.powers), clientId: input.clientId, nickname: v.nickname, kind: "request", body: v.title, artist: v.artist || null, note: v.note || null, createdAt: now }).returning();
    publish({ type: "message", roomId: GENERAL_ID, message: toPublic(card, false), clientId: card.clientId });
  }
  return { id: row.id, duplicate: false };
}

/** Lo que ve el público: los pedidos recientes que no se rechazaron (sin identificadores). */
export async function listRequestsPublic(db: Db, q: { clientId?: string }): Promise<PublicRequest[]> {
  const rows = await db
    .select()
    .from(songRequests)
    .where(inArray(songRequests.status, ["pending", "played"]))
    .orderBy(desc(songRequests.createdAt))
    .limit(20);
  return rows.map((r) => ({ id: r.id, nickname: r.nickname, title: r.title, artist: r.artist, note: r.note, status: r.status as RequestStatus, at: r.createdAt.toISOString(), mine: q.clientId !== undefined && r.clientId === q.clientId }));
}

/** Para el DJ: del pedido más viejo al más nuevo. */
export async function listRequestsAdmin(db: Db, actor: Actor | null, q: { status?: RequestStatus } = {}): Promise<AdminRequest[]> {
  assertCan(actor, "studio:update");
  const rows = await db
    .select()
    .from(songRequests)
    .where(q.status ? eq(songRequests.status, q.status) : undefined)
    .orderBy(asc(songRequests.createdAt))
    .limit(100);
  return rows.map((r) => ({ id: r.id, nickname: r.nickname, title: r.title, artist: r.artist, note: r.note, status: r.status as RequestStatus, at: r.createdAt.toISOString(), createdAt: r.createdAt.toISOString() }));
}

export async function setRequestStatus(db: Db, actor: Actor | null, id: string, status: RequestStatus): Promise<void> {
  assertCan(actor, "studio:update");
  await db.update(songRequests).set({ status, handledBy: actor.id, handledAt: new Date() }).where(eq(songRequests.id, id));
}

/** Autor de un mensaje de la sala, para moderar a partir de él sin exponer identificadores al navegador. */
export async function messageAuthor(db: Db, seq: number): Promise<{ clientId: string; userId: string | null; roomId: string; ipHash: string | null }> {
  const [m] = await db.select({ clientId: messages.clientId, authorId: messages.authorId, roomId: messages.conversationId, ipHash: messages.ipHash }).from(messages).where(and(eq(messages.seq, seq), inARoom(db)));
  if (!m) throw new DomainError("not_found", "Ese mensaje ya no existe.");
  return { clientId: m.clientId, userId: m.authorId ?? userIdOfClient(m.clientId), roomId: m.roomId, ipHash: m.ipHash };
}

/** Los últimos borrados de la sala: quien reconecta los quita de su pantalla. */
export async function listRemoved(db: Db, roomId: string = GENERAL_ID): Promise<number[]> {
  const rows = await db.select({ seq: messages.seq }).from(messages).where(and(eq(messages.conversationId, roomId), isNotNull(messages.deletedAt))).orderBy(desc(messages.deletedAt)).limit(200);
  return rows.map((r) => r.seq);
}
