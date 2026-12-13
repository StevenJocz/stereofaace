import { and, eq, gt, inArray, ne, or } from "drizzle-orm";
import type { Db } from "@/lib/db";
import { DomainError } from "@/lib/errors";
import { spaceProfiles } from "@/modules/spaces/schema";
import { users } from "@/modules/users/schema";
import { blockedIds } from "./blocks";
import { closeOwnerRoom, revokeViewer } from "./cam-video";
import { assertGuestAllowed, clientOf, type Guest } from "./guests";
import { publish } from "./hub";
import { cameraOn, connectionsOf, setCamera } from "./presence";
import { chatPowers } from "./roles";
import { chatCameraRequests, chatGuests } from "./schema";

/** Cuántas cámaras puede ver una persona a la vez (activas más solicitudes pendientes). */
export const MAX_WATCHING = 8;
/** Estados vivos de una solicitud. `monitor`: la administración o moderación ve la cámara sin pedir permiso. */
const ACTIVE = ["pending", "accepted", "monitor"];
/** Tras un rechazo no se vuelve a pedir a la misma persona antes de este tiempo. */
export const COOLDOWN_MS = 10 * 60_000;

type Row = typeof chatCameraRequests.$inferSelect;
export type CameraRequest = { id: string; nickname: string; username: string | null; at: string };
export type CameraState = { /** Mi cámara está encendida en esta sala. */ on: boolean; /** Moderación que está viendo mi cámara sin haber pedido permiso. */ monitors: CameraRequest[]; incoming: CameraRequest[]; outgoing: CameraRequest[]; watching: CameraRequest[]; sharing: CameraRequest[] };

const notify = (...userIds: string[]) => publish({ type: "cameras", userIds });

/** Quien mira: el id de una cuenta o un invitado con nombre. */
export type CameraViewer = string | Guest;
/** Con qué clave está en la sala (y recibe avisos) quien mira. */
export const viewerKey = (v: CameraViewer) => (typeof v === "string" ? v : v.clientId);
const keyOfRow = (r: Row) => r.viewerId ?? clientOf(r.guestId!);
const isViewer = (v: CameraViewer) => (typeof v === "string" ? eq(chatCameraRequests.viewerId, v) : eq(chatCameraRequests.guestId, v.id));
const inRoom = (roomId: string, key: string) => connectionsOf(roomId, key) > 0;

/** Pedir ver la cámara de `ownerId`. Los dos deben estar dentro de la sala y no haber bloqueo entre ellos. */
export async function requestCamera(db: Db, roomId: string, viewer: CameraViewer, ownerId: string, now: Date = new Date()): Promise<Row> {
  const key = viewerKey(viewer);
  const account = typeof viewer === "string" ? viewer : null;
  if (key === ownerId) throw new DomainError("camera_self", "No puedes pedir tu propia cámara.");
  if (typeof viewer !== "string") await assertGuestAllowed(db, viewer, now);
  if (!inRoom(roomId, key)) throw new DomainError("camera_not_present", "Entra a la sala para pedir una cámara.");
  if (!inRoom(roomId, ownerId)) throw new DomainError("camera_not_present", "Esa persona no está ahora en la sala.");
  if (!cameraOn(roomId, ownerId)) throw new DomainError("camera_off", "Esa persona no tiene la cámara encendida.");
  const [who] = account ? await db.select({ role: users.role }).from(users).where(eq(users.id, account)) : [];
  const staff = account && who ? (await chatPowers(db, { id: account, role: who.role }, roomId)).canModerate : false;
  // Mismo mensaje en los dos sentidos: no se revela quién bloqueó a quién. La moderación no queda fuera por un bloqueo.
  if (account && !staff && ((await blockedIds(db, ownerId)).includes(account) || (await blockedIds(db, account)).includes(ownerId))) throw new DomainError("camera_blocked", "No puedes pedir la cámara de esta persona.");
  const mine = await db.select().from(chatCameraRequests).where(and(eq(chatCameraRequests.conversationId, roomId), isViewer(viewer), inArray(chatCameraRequests.status, ACTIVE)));
  if (mine.some((r) => r.ownerId === ownerId)) throw new DomainError("camera_duplicate", "Ya pediste o ya ves la cámara de esta persona.");
  if (mine.filter((r) => r.status === "pending" || inRoom(roomId, r.ownerId)).length >= MAX_WATCHING) throw new DomainError("camera_limit", `Ya tienes ${MAX_WATCHING} cámaras entre abiertas y pendientes. Cierra una para pedir otra.`);
  const [refused] = staff
    ? []
    : await db
    .select({ id: chatCameraRequests.id })
    .from(chatCameraRequests)
    .where(and(eq(chatCameraRequests.conversationId, roomId), isViewer(viewer), eq(chatCameraRequests.ownerId, ownerId), eq(chatCameraRequests.status, "rejected"), gt(chatCameraRequests.answeredAt, new Date(now.getTime() - COOLDOWN_MS))));
  if (refused) throw new DomainError("camera_cooldown", "Esa persona rechazó tu solicitud hace poco. Inténtalo más tarde.");
  const [row] = await db
    .insert(chatCameraRequests)
    .values({ conversationId: roomId, ...(typeof viewer === "string" ? { viewerId: viewer } : { guestId: viewer.id }), ownerId, createdAt: now, ...(staff ? { status: "monitor", answeredAt: now } : {}) })
    .returning();
  notify(ownerId, key);
  return row;
}

/** Encender o apagar la propia cámara. Al apagarla se cortan sus solicitudes pendientes y los accesos ya dados. */
export async function setCameraOn(db: Db, roomId: string, userId: string, on: boolean): Promise<void> {
  if (!setCamera(roomId, userId, on)) throw new DomainError("camera_not_present", "Entra a la sala para usar tu cámara.");
  if (!on) {
    const ended = await db
      .update(chatCameraRequests)
      .set({ status: "ended", answeredAt: new Date() })
      .where(and(eq(chatCameraRequests.conversationId, roomId), eq(chatCameraRequests.ownerId, userId), inArray(chatCameraRequests.status, ACTIVE)))
      .returning();
    notify(userId, ...ended.map(keyOfRow));
    await closeOwnerRoom(roomId, userId);
  }
  // Al encender también hay que avisar: el navegador de su dueña actualiza el botón y abre su propia vista.
  if (on) notify(userId);
  publish({ type: "presence", roomId });
}

/** Solo quien recibe la solicitud la acepta o la rechaza, y solo mientras esté pendiente. */
export async function answerCameraRequest(db: Db, roomId: string, ownerId: string, id: string, accept: boolean, now: Date = new Date()): Promise<void> {
  const [row] = await db
    .update(chatCameraRequests)
    .set({ status: accept ? "accepted" : "rejected", answeredAt: now })
    .where(and(eq(chatCameraRequests.id, id), eq(chatCameraRequests.conversationId, roomId), eq(chatCameraRequests.ownerId, ownerId), eq(chatCameraRequests.status, "pending")))
    .returning();
  if (!row) throw new DomainError("not_found", "Esa solicitud ya no existe.");
  notify(row.ownerId, keyOfRow(row));
}

/** Quien comparte corta el acceso (salvo el de la moderación: ese solo se corta apagando la cámara), o quien mira deja de ver (o cancela lo que estaba pendiente). */
export async function endCameraAccess(db: Db, roomId: string, user: CameraViewer, id: string, now: Date = new Date()): Promise<void> {
  const asOwner = typeof user === "string" ? and(eq(chatCameraRequests.ownerId, user), ne(chatCameraRequests.status, "monitor")) : undefined;
  const [row] = await db
    .update(chatCameraRequests)
    .set({ status: "ended", answeredAt: now })
    .where(and(eq(chatCameraRequests.id, id), eq(chatCameraRequests.conversationId, roomId), inArray(chatCameraRequests.status, ACTIVE), or(asOwner, isViewer(user))))
    .returning();
  if (!row) throw new DomainError("not_found", "Esa solicitud ya no existe.");
  notify(row.ownerId, keyOfRow(row));
  await revokeViewer(roomId, row.ownerId, keyOfRow(row));
}

/** Lo que esa persona debe ver en la sala. Solo cuenta lo que tiene a la otra parte dentro de la sala ahora mismo. */
export async function cameraState(db: Db, roomId: string, viewer: CameraViewer): Promise<CameraState> {
  const key = viewerKey(viewer);
  const mineAsOwner = typeof viewer === "string" ? eq(chatCameraRequests.ownerId, viewer) : undefined;
  const rows = await db
    .select()
    .from(chatCameraRequests)
    .where(and(eq(chatCameraRequests.conversationId, roomId), inArray(chatCameraRequests.status, ACTIVE), or(mineAsOwner, isViewer(viewer))));
  const other = (r: Row) => (r.ownerId === key ? keyOfRow(r) : r.ownerId);
  const live = rows.filter((r) => inRoom(roomId, other(r)));
  const who = new Map<string, { nickname: string; username: string | null }>();
  const accounts = [...new Set(live.flatMap((r) => (r.ownerId === key ? (r.viewerId ? [r.viewerId] : []) : [r.ownerId])))];
  if (accounts.length) {
    const people = await db.select({ id: users.id, name: users.name, displayName: spaceProfiles.displayName, username: spaceProfiles.username, status: spaceProfiles.status }).from(users).leftJoin(spaceProfiles, eq(spaceProfiles.userId, users.id)).where(inArray(users.id, accounts));
    for (const p of people) who.set(p.id, { nickname: p.displayName ?? p.name, username: p.status === "published" ? p.username : null });
  }
  const guests = [...new Set(live.flatMap((r) => (r.ownerId === key && r.guestId ? [r.guestId] : [])))];
  if (guests.length) {
    const people = await db.select({ id: chatGuests.id, nickname: chatGuests.nickname }).from(chatGuests).where(inArray(chatGuests.id, guests));
    for (const p of people) who.set(clientOf(p.id), { nickname: `${p.nickname} (invitado)`, username: null });
  }
  const view = (r: Row): CameraRequest => ({ id: r.id, ...(who.get(other(r)) ?? { nickname: "Alguien", username: null }), at: r.createdAt.toISOString() });
  const mine = (r: Row) => r.ownerId === key;
  return {
    on: typeof viewer === "string" && cameraOn(roomId, viewer),
    incoming: live.filter((r) => mine(r) && r.status === "pending").map(view),
    outgoing: live.filter((r) => !mine(r) && r.status === "pending").map(view),
    watching: live.filter((r) => !mine(r) && r.status !== "pending").map(view),
    sharing: live.filter((r) => mine(r) && r.status !== "pending").map(view),
    monitors: live.filter((r) => mine(r) && r.status === "monitor").map(view),
  };
}
