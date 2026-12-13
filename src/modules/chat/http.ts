import { ZodError } from "zod";
import type { Db } from "@/lib/db";
import { DomainError } from "@/lib/errors";
import { sameOrigin } from "@/lib/csrf";
import { rateLimit } from "@/lib/rate-limit";
import { ForbiddenError, type Actor } from "@/lib/rbac";
import { mediaIdOf, parseYoutubeId, prepareMedia, readChatMedia, type MediaKind } from "./attachments";
import { createGuest, guestCookie, type Guest } from "./guests";
import { ipHash, isIpMuted } from "./ip-mutes";
import { roomFullFor, MAX_ROOM_USERS } from "./presence";
import { publish } from "./hub";
import { setStatus, type PresenceStatus } from "./presence";
import { sendBuzz } from "./buzz";
import { publishToken, watchToken } from "./cam-video";
import { answerCameraRequest, cameraState, endCameraAccess, requestCamera, setCameraOn } from "./cameras";
import { getStyle, saveStyle, validateStyle } from "./style";
import { flagSticker, listStickers, readSticker, removeSticker, setFavorite, uploadSticker } from "./stickers";
import { getRoom } from "./rooms";
import { banUser, listSanctioned, listTeam, setRoomRole, unbanUser, userIdByUsername } from "./moderation";
import { chatPowers, isRoomRole } from "./roles";
import { guarded, reply } from "@/modules/studio/http";
import type { SessionUser } from "@/modules/users/auth";
import { flagUserGif, listSharedGifs, listUserGifs, removeUserGif, uploadUserGif } from "./user-gifs";
import {
  createRequest,
  assertNotMuted,
  chatIdentity,
  deleteMessage,
  getChatConfig,
  listMessages,
  listMessagesAdmin,
  listRequestsAdmin,
  listRequestsPublic,
  messageAuthor,
  muteClient,
  postMessage,
  saveChatConfig,
  setRequestStatus,
  setSpeakersOnly,
  type RequestStatus,
} from "./service";

const NO_STORE = { "cache-control": "no-store" };
const json = (data: unknown, status = 200) => Response.json(data, { status, headers: NO_STORE });

function tooFast(retryAfterMs: number, message: string): Response {
  return Response.json({ error: message }, { status: 429, headers: { ...NO_STORE, "retry-after": String(Math.max(1, Math.ceil(retryAfterMs / 1000))) } });
}

const FORBIDDEN_CODES = new Set(["chat_off", "chat_muted", "requests_off", "chat_banned", "chat_restricted", "chat_forbidden", "chat_protected", "not_in_room", "buzz_blocked", "buzz_busy"]);

/** Errores esperables del chat público → respuestas claras; lo inesperado se registra y no se detalla. */
async function publicGuard(work: () => Promise<Response>): Promise<Response> {
  try {
    return await work();
  } catch (error) {
    if (error instanceof ForbiddenError) return json({ error: "No tienes permiso para moderar." }, 403);
    if (error instanceof ZodError) return json({ error: error.issues[0]?.message ?? "Datos no válidos." }, 400);
    if (error instanceof DomainError) return json({ error: error.message, code: error.code }, error.code === "auth_required" ? 401 : error.code === "not_found" ? 404 : error.code === "video_unavailable" ? 503 : error.code === "buzz_cooldown" ? 429 : FORBIDDEN_CODES.has(error.code) ? 403 : 400);
    console.error("[chat]", error);
    return json({ error: "No se pudo completar la petición." }, 500);
  }
}

const asObj = (b: unknown): Record<string, unknown> | null => (b && typeof b === "object" && !Array.isArray(b) ? (b as Record<string, unknown>) : null);
const str = (v: unknown) => (typeof v === "string" ? v : "");

const AUTH_REQUIRED = { error: "Regístrate gratis o entra a tu cuenta para participar.", code: "auth_required" };
const authRequired = () => json(AUTH_REQUIRED, 401);

/** Lo que el panel necesita saber de quien mira: si tiene cuenta y con qué apodo escribiría. */
export async function viewerOf(db: Db, user: SessionUser | null, guest: Guest | null = null): Promise<{ signedIn: boolean; nickname: string | null; clientId: string | null; guest?: boolean; style?: { text: string; bubble: string } | null }> {
  if (!user) return guest ? { signedIn: false, nickname: guest.nickname, clientId: guest.clientId, guest: true } : { signedIn: false, nickname: null, clientId: null };
  try {
    const id = await chatIdentity(db, user);
    return { signedIn: true, nickname: id.nickname, clientId: id.clientId, style: await getStyle(db, user.id) };
  } catch {
    return { signedIn: true, nickname: null, clientId: null }; // cuenta suspendida del chat
  }
}

/** Sala pedida por su dirección (General si no se dice), ya comprobado que quien mira puede verla. */
const roomOf = (db: Db, slug: unknown, user: SessionUser | null) => getRoom(db, typeof slug === "string" && slug ? slug : "general", { signedIn: user !== null });

const cursor = (v: string | null) => (v !== null && /^\d{1,15}$/.test(v) ? Number(v) : undefined);

/* ───────────── Público ───────────── */

export function publicChatGet(db: Db, q: { after: string | null; before?: string | null; user: SessionUser | null; guest?: Guest | null; room?: string | null }): Promise<Response> {
  return publicGuard(async () => {
    const room = await roomOf(db, q.room, q.user);
    const viewer = await viewerOf(db, q.user, q.guest ?? null);
    const [config, list] = await Promise.all([getChatConfig(db), listMessages(db, { roomId: room.id, viewerId: q.user?.id, after: cursor(q.after), before: cursor(q.before ?? null), clientId: viewer.clientId ?? undefined })]);
    return json({ config, ...list, viewer: { signedIn: viewer.signedIn, nickname: viewer.nickname, ...(viewer.guest ? { guest: true } : {}), ...(viewer.style !== undefined ? { style: viewer.style } : {}) } });
  });
}

export function publicChatPost(db: Db, body: unknown, ip: string, user: SessionUser | null, guest: Guest | null = null): Promise<Response> {
  return publicGuard(async () => {
    if (!user && !guest) return authRequired();
    const b = asObj(body);
    if (!b) return json({ error: "Petición no válida." }, 400);
    // Un invitado solo escribe texto: GIF, video y anuncios piden cuenta.
    if (!user && (str(b.gif) || str(b.youtube) || str(b.sticker) || b.announce === true)) return json({ error: "Para enviar eso necesitas una cuenta. Regístrate gratis.", code: "auth_required" }, 401);
    const id = user ? await chatIdentity(db, user) : { clientId: guest!.clientId, nickname: guest!.nickname, verified: false };
    const byClient = rateLimit(`chat:c:${id.clientId}`, 1, user ? 2000 : 3000);
    if (!byClient.ok) return tooFast(byClient.retryAfterMs, "Vas muy rápido: espera un par de segundos.");
    const byIp = rateLimit(`chat:ip:${ip}`, 15, 30_000);
    if (!byIp.ok) return tooFast(byIp.retryAfterMs, "Demasiados mensajes desde tu conexión. Espera un momento.");
    const room = await roomOf(db, b.room, user);
    // Sala llena: no se escribe sin estar dentro (el equipo sí puede).
    if (roomFullFor(room.id, user?.id ?? guest!.clientId) && !(user && (await chatPowers(db, user, room.id)).canModerate)) return json({ error: `La sala está llena (${MAX_ROOM_USERS} personas). Inténtalo en un rato o entra a otra sala.`, code: "room_full" }, 403);
    const videoId = str(b.youtube) ? parseYoutubeId(str(b.youtube)) : null;
    if (str(b.youtube) && !videoId) return json({ error: "Pega un enlace de YouTube válido." }, 400);
    const m = await postMessage(db, { roomId: room.id, clientId: id.clientId, nickname: id.nickname, verified: id.verified, userId: user?.id, ipHash: ipHash(ip), text: str(b.text) || undefined, gif: str(b.gif) || undefined, announce: b.announce === true, attachment: videoId ? { kind: "yt", videoId } : str(b.sticker) ? { kind: "sticker", id: str(b.sticker) } : undefined });
    return json({ message: m }, 201);
  });
}

/** Crea un invitado: POST {nickname}. Pone la cookie; el nombre debe estar libre. */
export function chatGuestHandler(db: Db, request: Request, body: unknown, ip: string): Promise<Response> {
  return publicGuard(async () => {
    if (!sameOrigin(request)) return json({ error: "Origen no permitido." }, 403);
    const b = asObj(body);
    if (!b) return json({ error: "Petición no válida." }, 400);
    const byIp = rateLimit(`chat:guest:${ip}`, 8, 3600_000);
    if (!byIp.ok) return tooFast(byIp.retryAfterMs, "Demasiados intentos. Espera un rato.");
    const { token, guest } = await createGuest(db, str(b.nickname));
    return Response.json({ viewer: { signedIn: false, nickname: guest.nickname, guest: true } }, { status: 201, headers: { ...NO_STORE, "set-cookie": guestCookie(token) } });
  });
}

/** Colores de letra y burbuja de quien escribe: `{ text, bubble }` o `{ reset: true }`. Solo con cuenta. */
export function chatStyleHandler(db: Db, request: Request, body: unknown, user: SessionUser | null, ip: string): Promise<Response> {
  return publicGuard(async () => {
    if (!user) return authRequired();
    if (!sameOrigin(request)) return json({ error: "Origen no permitido." }, 403);
    const b = asObj(body);
    if (!b) return json({ error: "Petición no válida." }, 400);
    const limit = rateLimit(`chat:style:${user.id}:${ip}`, 20, 60_000);
    if (!limit.ok) return tooFast(limit.retryAfterMs, "Demasiados cambios. Espera un momento.");
    if (b.reset === true) {
      await saveStyle(db, user.id, null);
      return json({ style: null });
    }
    const style = validateStyle(b.text, b.bubble);
    if (!style) return json({ error: "Elige colores válidos y que el texto se lea bien sobre el fondo." }, 400);
    await saveStyle(db, user.id, style);
    return json({ style });
  });
}

/** Imagen, nota de voz o dibujo: POST multipart («file», «kind», «room», «text» opcional). Mismas reglas que un mensaje. */
export function chatMediaPostHandler(db: Db, user: SessionUser | null, request: Request, ip: string, root: string): Promise<Response> {
  return publicGuard(async () => {
    if (!user) return authRequired();
    if (!sameOrigin(request)) return json({ error: "Origen no permitido." }, 403);
    const id = await chatIdentity(db, user);
    const byClient = rateLimit(`chat:media:c:${id.clientId}`, 1, 4000);
    if (!byClient.ok) return tooFast(byClient.retryAfterMs, "Espera unos segundos antes de enviar otro archivo.");
    const byHour = rateLimit(`chat:media:h:${id.clientId}`, 40, 3600_000);
    if (!byHour.ok) return tooFast(byHour.retryAfterMs, "Enviaste muchos archivos seguidos. Espera un rato.");
    const byIp = rateLimit(`chat:media:ip:${ip}`, 30, 60_000);
    if (!byIp.ok) return tooFast(byIp.retryAfterMs, "Demasiados archivos desde tu conexión. Espera un momento.");
    const declared = Number(request.headers.get("content-length") ?? "NaN");
    if (!Number.isFinite(declared)) return json({ error: "Falta el tamaño del contenido." }, 411);
    if (declared > 2 * 1024 * 1024) return json({ error: "El archivo supera el máximo de 1,8 MB." }, 413);
    const form = await request.formData().catch(() => null);
    if (!form) return json({ error: "Cuerpo no válido." }, 400);
    const kind = String(form.get("kind") ?? "");
    const file = form.get("file");
    if (!(["img", "voice", "draw"] as string[]).includes(kind) || !(file instanceof File) || file.size === 0) return json({ error: "Elige un archivo." }, 400);
    const room = await roomOf(db, String(form.get("room") ?? ""), user);
    const text = form.get("text");
    const media = await prepareMedia(kind as MediaKind, file);
    const m = await postMessage(db, { roomId: room.id, clientId: id.clientId, nickname: id.nickname, verified: id.verified, userId: user.id, ipHash: ipHash(ip), text: typeof text === "string" && text ? text : undefined, attachment: { ...media, root } });
    return json({ message: m }, 201);
  });
}

/** Sirve el archivo de un mensaje (sin caché: al borrarse o bloquearse deja de verse). */
export async function chatMediaGetHandler(db: Db, user: SessionUser | null, attachmentId: string, root: string): Promise<Response> {
  const file = mediaIdOf(`img:${attachmentId}`) ? await readChatMedia(db, attachmentId, user?.id ?? null, root).catch(() => null) : null;
  if (!file) return new Response(null, { status: 404 });
  return new Response(new Uint8Array(file.bytes), {
    headers: { "content-type": file.mime, "cache-control": "private, no-store", "x-content-type-options": "nosniff", "content-security-policy": "default-src 'none'; sandbox" },
  });
}

const STATUSES: readonly string[] = ["online", "busy", "away"];

/** Estado de presencia propio: POST {room, status?: online|busy|away, idle?: boolean}. Solo cuentas. */
export function chatStatusHandler(db: Db, user: SessionUser | null, request: Request, ip: string): Promise<Response> {
  return publicGuard(async () => {
    if (!user) return authRequired();
    if (!sameOrigin(request)) return json({ error: "Origen no permitido." }, 403);
    const b = asObj(await request.json().catch(() => null));
    if (!b) return json({ error: "Petición no válida." }, 400);
    const status = b.status === undefined ? undefined : typeof b.status === "string" && STATUSES.includes(b.status) ? (b.status as PresenceStatus) : null;
    const idle = b.idle === undefined ? undefined : typeof b.idle === "boolean" ? b.idle : null;
    if (status === null || idle === null || (status === undefined && idle === undefined)) return json({ error: "Datos no válidos." }, 400);
    const byUser = rateLimit(`chat:status:${user.id}`, 60, 60_000);
    if (!byUser.ok) return tooFast(byUser.retryAfterMs, "Demasiados cambios seguidos. Espera un momento.");
    const byIp = rateLimit(`chat:status:ip:${ip}`, 300, 60_000);
    if (!byIp.ok) return tooFast(byIp.retryAfterMs, "Demasiados cambios desde tu conexión. Espera un momento.");
    const room = await roomOf(db, b.room, user);
    if (!setStatus(room.id, user.id, { status, idle })) throw new DomainError("not_in_room", "Entra a la sala para cambiar tu estado.");
    publish({ type: "presence", roomId: room.id });
    return json({ ok: true });
  });
}

/** Zumbido a otra persona de la sala: POST {room, username}. Solo cuentas. */
export function chatBuzzHandler(db: Db, user: SessionUser | null, request: Request, ip: string): Promise<Response> {
  return publicGuard(async () => {
    if (!user) return authRequired();
    if (!sameOrigin(request)) return json({ error: "Origen no permitido." }, 403);
    const b = asObj(await request.json().catch(() => null));
    if (!b || typeof b.username !== "string") return json({ error: "Datos no válidos." }, 400);
    const byIp = rateLimit(`chat:buzz:ip:${ip}`, 30, 60_000);
    if (!byIp.ok) return tooFast(byIp.retryAfterMs, "Demasiados zumbidos desde tu conexión. Espera un momento.");
    const room = await roomOf(db, b.room, user);
    await sendBuzz(db, room.id, user.id, await userIdByUsername(db, b.username));
    return json({ ok: true });
  });
}

/** Solicitudes de cámara. GET ?room → estado; POST {action: request|accept|reject|end, room, username|id}. Un invitado solo pide, mira y deja de mirar. */
export function chatCamerasHandler(db: Db, user: SessionUser | null, request: Request, ip: string, guest: Guest | null = null): Promise<Response> {
  return publicGuard(async () => {
    const viewer = user?.id ?? guest;
    if (!viewer) return authRequired();
    const who = user?.id ?? guest!.clientId;
    // Un invitado silenciado (él o su conexión) no participa en las cámaras.
    if (!user && request.method !== "GET" && (await isIpMuted(db, ipHash(ip), new Date()))) return json({ error: "Tu conexión está silenciada por un rato.", code: "chat_muted" }, 403);
    if (request.method === "GET") {
      const room = await roomOf(db, new URL(request.url).searchParams.get("room"), user);
      return json(await cameraState(db, room.id, viewer));
    }
    if (!sameOrigin(request)) return json({ error: "Origen no permitido." }, 403);
    const b = asObj(await request.json().catch(() => null));
    if (!b) return json({ error: "Petición no válida." }, 400);
    const room = await roomOf(db, b.room, user);
    switch (b.action) {
      case "request": {
        if (typeof b.username !== "string") return json({ error: "Datos no válidos." }, 400);
        const byUser = rateLimit(`chat:cam:${who}`, user ? 20 : 5, 60_000);
        if (!byUser.ok) return tooFast(byUser.retryAfterMs, "Demasiadas solicitudes seguidas. Espera un momento.");
        const byIp = rateLimit(`chat:cam:ip:${ip}`, 60, 60_000);
        if (!byIp.ok) return tooFast(byIp.retryAfterMs, "Demasiadas solicitudes desde tu conexión. Espera un momento.");
        const r = await requestCamera(db, room.id, viewer, await userIdByUsername(db, b.username));
        return json({ id: r.id, status: r.status }, 201);
      }
      case "accept":
      case "reject":
        if (!user) return authRequired();
        if (typeof b.id !== "string") return json({ error: "Datos no válidos." }, 400);
        await answerCameraRequest(db, room.id, user.id, b.id, b.action === "accept");
        return json({ ok: true });
      case "token": {
        const byUser = rateLimit(`chat:camtoken:${who}`, 120, 60_000);
        if (!byUser.ok) return tooFast(byUser.retryAfterMs, "Demasiadas conexiones seguidas. Espera un momento.");
        if (b.mode === "publish") {
          if (!user) return authRequired();
          return json(await publishToken(db, room.id, { id: user.id, name: user.name }));
        }
        if (b.mode === "watch" && typeof b.id === "string") return json(await watchToken(db, room.id, user ?? guest!, b.id));
        return json({ error: "Datos no válidos." }, 400);
      }
      case "on":
      case "off":
        if (!user) return authRequired();
        await setCameraOn(db, room.id, user.id, b.action === "on");
        return json({ ok: true });
      case "end":
        if (typeof b.id !== "string") return json({ error: "Datos no válidos." }, 400);
        await endCameraAccess(db, room.id, viewer, b.id);
        return json({ ok: true });
      default:
        return json({ error: "Datos no válidos." }, 400);
    }
  });
}

/** Banco de stickers. GET lista (favoritos, banco, míos); POST multipart sube uno; POST JSON {id, favorite} marca favorito; DELETE ?id borra uno propio. */
export function stickersHandler(db: Db, user: SessionUser | null, request: Request, root: string): Promise<Response> {
  return publicGuard(async () => {
    if (!user) return authRequired();
    if (request.method === "GET") return json(await listStickers(db, user.id));
    if (!sameOrigin(request)) return json({ error: "Origen no permitido." }, 403);
    if (request.method === "DELETE") {
      await removeSticker(db, user.id, root, new URL(request.url).searchParams.get("id") ?? "");
      return json({ ok: true });
    }
    if ((request.headers.get("content-type") ?? "").includes("application/json")) {
      const b = asObj(await request.json().catch(() => null));
      if (!b || typeof b.id !== "string" || typeof b.favorite !== "boolean") return json({ error: "Datos no válidos." }, 400);
      if (!rateLimit(`chat:stk:fav:${user.id}`, 60, 60_000).ok) return json({ error: "Demasiados cambios seguidos. Espera un momento." }, 429);
      await setFavorite(db, user.id, b.id, b.favorite);
      return json({ ok: true });
    }
    await assertNotMuted(db, clientOf(user.id), new Date());
    const declared = Number(request.headers.get("content-length") ?? "NaN");
    if (!Number.isFinite(declared)) return json({ error: "Falta el tamaño del contenido." }, 411);
    if (declared > 700 * 1024) return json({ error: "El sticker supera el máximo de 512 KB." }, 413);
    if (!rateLimit(`chat:stk:up:${user.id}`, 20, 3600_000).ok) return json({ error: "Subiste muchos stickers seguidos. Espera un rato." }, 429);
    const form = await request.formData().catch(() => null);
    const file = form?.get("file");
    if (!(file instanceof File)) return json({ error: "Elige un sticker." }, 400);
    return json({ sticker: await uploadSticker(db, user.id, root, file, String(form?.get("name") ?? "")) }, 201);
  });
}

/** El archivo de un sticker (cualquiera lo ve en el chat; el equipo puede retirarlo). */
export async function stickerGetHandler(db: Db, id: string, root: string): Promise<Response> {
  const file = await readSticker(db, id, root).catch(() => null);
  if (!file) return new Response(null, { status: 404 });
  return new Response(new Uint8Array(file.bytes), {
    headers: { "content-type": file.mime, "cache-control": "public, max-age=3600", "x-content-type-options": "nosniff", "content-security-policy": "default-src 'none'; sandbox" },
  });
}

export function publicRequestsGet(db: Db, q: { user: SessionUser | null }): Promise<Response> {
  return publicGuard(async () => {
    const viewer = await viewerOf(db, q.user);
    const [config, requests] = await Promise.all([getChatConfig(db), listRequestsPublic(db, { clientId: viewer.clientId ?? undefined })]);
    return json({ config, requests, viewer: { signedIn: viewer.signedIn, nickname: viewer.nickname } });
  });
}

export function publicRequestPost(db: Db, body: unknown, ip: string, user: SessionUser | null): Promise<Response> {
  return publicGuard(async () => {
    if (!user) return authRequired();
    const b = asObj(body);
    if (!b) return json({ error: "Petición no válida." }, 400);
    const id = await chatIdentity(db, user);
    const byClient = rateLimit(`req:c:${id.clientId}`, 1, 20_000);
    if (!byClient.ok) return tooFast(byClient.retryAfterMs, "Espera unos segundos antes de pedir otra canción.");
    const byIp = rateLimit(`req:ip:${ip}`, 6, 60_000);
    if (!byIp.ok) return tooFast(byIp.retryAfterMs, "Demasiados pedidos desde tu conexión. Espera un momento.");
    const r = await createRequest(db, { clientId: id.clientId, nickname: id.nickname, title: str(b.title), artist: str(b.artist) || undefined, note: str(b.note) || undefined });
    return json(r, r.duplicate ? 200 : 201);
  });
}

/* ───────────── Moderación desde el chat ───────────── */

const UUID = /^[0-9a-f-]{36}$/i;
const clientOf = (userId: string) => `u${userId.replace(/-/g, "")}`;

/** GET: sancionados (o el equipo, con ?team=1) de una sala. POST: borrar, silenciar, expulsar, readmitir, nombrar y «solo altavoces». */
export function chatModerateHandler(db: Db, user: SessionUser | null, request: Request): Promise<Response> {
  return publicGuard(async () => {
    if (!user) return authRequired();
    if (request.method === "GET") {
      const params = new URL(request.url).searchParams;
      const room = await roomOf(db, params.get("room"), user);
      return json({ people: params.has("team") ? await listTeam(db, user, room.id) : await listSanctioned(db, user, room.id) });
    }
    if (!sameOrigin(request)) return json({ error: "Origen no permitido." }, 403);
    const b = asObj(await request.json().catch(() => null));
    if (!b) return json({ error: "Petición no válida." }, 400);
    const bad = () => json({ error: "Datos no válidos." }, 400);
    const author = () => messageAuthor(db, typeof b.messageId === "number" && Number.isInteger(b.messageId) ? b.messageId : -1);
    const room = async () => (await roomOf(db, b.room, user)).id;
    /** Cuenta y sala sobre las que se actúa: las del mensaje, o la sala indicada y un @usuario. */
    const target = async () => {
      if (UUID.test(str(b.userId))) return { roomId: await room(), userId: str(b.userId) };
      if (typeof b.username === "string") return { roomId: await room(), userId: await userIdByUsername(db, b.username) };
      const a = await author();
      if (!a.userId) throw new DomainError("not_found", "Ese mensaje no pertenece a una cuenta.");
      return { roomId: a.roomId, userId: a.userId };
    };
    switch (b.action) {
      case "delete":
        if (typeof b.messageId !== "number") return bad();
        await deleteMessage(db, user, b.messageId);
        break;
      case "mute": {
        if (typeof b.minutes !== "number" || !(b.minutes > 0)) return bad();
        const a = await author();
        await muteClient(db, user, a.clientId, b.minutes, new Date(), a.roomId, a.ipHash);
        break;
      }
      case "ban": {
        const t = await target();
        await banUser(db, user, t.roomId, t.userId, { everywhere: b.everywhere === true });
        break;
      }
      case "unban":
        if (!UUID.test(str(b.userId))) return bad();
        await unbanUser(db, user, await room(), str(b.userId));
        break;
      case "unmute":
        if (!UUID.test(str(b.userId))) return bad();
        await muteClient(db, user, clientOf(str(b.userId)), 0, new Date(), await room());
        break;
      case "role": {
        if (b.role !== null && !isRoomRole(b.role)) return bad();
        const t = await target();
        await setRoomRole(db, user, t.roomId, t.userId, b.role);
        break;
      }
      case "speakersOnly":
        if (typeof b.value !== "boolean") return bad();
        await setSpeakersOnly(db, user, b.value, await room());
        break;
      default:
        return bad();
    }
    return json({ ok: true });
  });
}

/* ───────────── GIF propios ───────────── */

/** Mis GIF y los de la comunidad: lista (GET), subir (POST multipart «file») y borrar el propio (DELETE ?id=). Solo con sesión. */
export function userGifsHandler(db: Db, user: SessionUser | null, request: Request, root: string): Promise<Response> {
  return publicGuard(async () => {
    if (!user) return authRequired();
    if (request.method === "GET") return json({ gifs: await listUserGifs(db, user.id), shared: await listSharedGifs(db, user.id) });
    if (!sameOrigin(request)) return json({ error: "Origen no permitido." }, 403);
    if (request.method === "DELETE") {
      const id = new URL(request.url).searchParams.get("id") ?? "";
      if (!/^[0-9a-f-]{36}$/i.test(id)) return json({ error: "GIF no válido." }, 400);
      await removeUserGif(db, user.id, root, id);
      return json({ ok: true });
    }
    await assertNotMuted(db, clientOf(user.id), new Date());
    const declared = Number(request.headers.get("content-length") ?? "NaN");
    if (!Number.isFinite(declared)) return json({ error: "Falta el tamaño del contenido." }, 411);
    if (declared > 2.5 * 1024 * 1024) return json({ error: "El GIF supera el máximo de 2 MB." }, 413);
    if (!rateLimit(`chat:gif:${user.id}`, 10, 3600_000).ok) return json({ error: "Subiste muchos GIF seguidos. Espera un rato." }, 429);
    let form: FormData;
    try {
      form = await request.formData();
    } catch {
      return json({ error: "Cuerpo no válido." }, 400);
    }
    const file = form.get("file");
    if (!(file instanceof File)) return json({ error: "Elige un GIF." }, 400);
    return json({ gif: await uploadUserGif(db, user.id, root, file) }, 201);
  });
}

/* ───────────── Estudio ───────────── */

/** Un solo sondeo trae todo lo que el DJ necesita: interruptores, mensajes nuevos y pedidos pendientes. */
export function studioChatFeed(db: Db, actor: Actor | null, q: { after: string | null }): Promise<Response> {
  return guarded(actor, async () => {
    const [config, list, requests] = await Promise.all([
      getChatConfig(db),
      listMessagesAdmin(db, actor, { after: cursor(q.after) }),
      listRequestsAdmin(db, actor, { status: "pending" }),
    ]);
    return Response.json({ config, ...list, requests }, { headers: NO_STORE });
  });
}

export function studioChatAction(db: Db, actor: Actor | null, body: unknown): Promise<Response> {
  return guarded(actor, async () => {
    const b = asObj(body);
    if (!b) return reply(400, "Petición no válida.");
    switch (b.action) {
      case "delete":
        if (typeof b.id !== "number") return reply(400, "Mensaje no válido.");
        await deleteMessage(db, actor, b.id);
        return Response.json({ ok: true });
      case "mute":
        if (typeof b.clientId !== "string" || typeof b.minutes !== "number") return reply(400, "Datos no válidos.");
        await muteClient(db, actor, b.clientId, b.minutes);
        return Response.json({ ok: true });
      case "request":
        if (typeof b.id !== "string" || !["pending", "played", "rejected"].includes(str(b.status))) return reply(400, "Datos no válidos.");
        await setRequestStatus(db, actor, b.id, b.status as RequestStatus);
        return Response.json({ ok: true });
      case "sticker-remove":
        if (typeof b.id !== "string") return reply(400, "Sticker no válido.");
        await flagSticker(db, actor, b.id);
        return Response.json({ ok: true });
      case "gif-remove":
        if (typeof b.key !== "string") return reply(400, "GIF no válido.");
        await flagUserGif(db, actor, b.key);
        return Response.json({ ok: true });
      case "config":
        await saveChatConfig(db, actor, { enabled: b.enabled === true, requestsEnabled: b.requestsEnabled === true });
        return Response.json({ ok: true });
      default:
        return reply(400, "Acción no válida.");
    }
  });
}
