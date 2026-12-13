import { and, eq, inArray } from "drizzle-orm";
import type { Db } from "@/lib/db";
import { spaceAssets, spaceFollows, spaceProfiles, DEFAULT_PRIVACY } from "@/modules/spaces/schema";
import { assetUrl } from "@/modules/spaces/profile";
import { users } from "@/modules/users/schema";
import { guestNames } from "./guests";
import { blockedIds } from "./blocks";
import { isRoomRole, type ChatRole } from "./roles";
import { roomMembers } from "./schema";

/**
 * Quién tiene abierta cada sala ahora mismo. Vive en la memoria del proceso (como los avisos en vivo) y no guarda
 * historial. `key` es el id de la cuenta o, sin sesión, la dirección: así cada quien cuenta una vez por sala.
 */
export type PresenceStatus = "online" | "busy" | "away";
/** `status` lo elige la persona; `idle` lo marca su navegador tras 5 minutos sin actividad. */
type Entry = { count: number; userId: string | null; camera: boolean; status: PresenceStatus; idle: boolean };

/** Ocupado y ausente elegidos a mano mandan; en línea pasa a ausente cuando hay inactividad. */
export const effectiveStatus = (e: { status: PresenceStatus; idle: boolean }): PresenceStatus => (e.status === "online" && e.idle ? "away" : (e.status ?? "online"));
const g = globalThis as unknown as { __sfPresence?: Map<string, Map<string, Entry>> };
const rooms = (g.__sfPresence ??= new Map<string, Map<string, Entry>>());

/** Cada sala admite como máximo esta cantidad de personas a la vez (cada cuenta, invitado o conexión cuenta una). */
export const MAX_ROOM_USERS = 100;

/** ¿Está llena para quien no está dentro? Quien ya está puede reconectar o abrir otra pestaña. */
export const roomFullFor = (roomId: string, key: string): boolean => {
  const room = rooms.get(roomId);
  return Boolean(room && room.size >= MAX_ROOM_USERS && !room.has(key));
};

export function join(roomId: string, key: string, userId: string | null): () => void {
  const room = rooms.get(roomId) ?? new Map<string, Entry>();
  rooms.set(roomId, room);
  const entry = room.get(key) ?? { count: 0, userId, camera: false, status: "online" as PresenceStatus, idle: false };
  entry.count++;
  room.set(key, entry);
  let gone = false;
  return () => {
    if (gone) return;
    gone = true;
    if (--entry.count > 0) return;
    room.delete(key);
    if (room.size === 0) rooms.delete(roomId);
  };
}

/** Enciende o apaga la cámara de una cuenta en esa sala. false si la persona no está dentro. Solo vive mientras esté conectada. */
export function setCamera(roomId: string, userId: string, on: boolean): boolean {
  let found = false;
  for (const e of rooms.get(roomId)?.values() ?? []) {
    if (e.userId === userId) {
      e.camera = on;
      found = true;
    }
  }
  return found;
}

/** Cambia el estado de una cuenta en la sala. false si no está dentro. */
export function setStatus(roomId: string, userId: string, change: { status?: PresenceStatus; idle?: boolean }): boolean {
  let found = false;
  for (const e of rooms.get(roomId)?.values() ?? []) {
    if (e.userId !== userId) continue;
    found = true;
    if (change.status) e.status = change.status;
    if (change.idle !== undefined) e.idle = change.idle;
  }
  return found;
}

export const statusOf = (roomId: string, userId: string): PresenceStatus => {
  const e = [...(rooms.get(roomId)?.values() ?? [])].find((x) => x.userId === userId);
  return e ? effectiveStatus(e) : "online";
};

export const cameraOn = (roomId: string, userId: string): boolean => [...(rooms.get(roomId)?.values() ?? [])].some((e) => e.userId === userId && e.camera);

/** Conexiones abiertas de esa persona en la sala (varias pestañas cuentan una vez en la lista, pero aquí se suman). */
export const connectionsOf = (roomId: string, key: string): number => rooms.get(roomId)?.get(key)?.count ?? 0;

/** Nombre con el que se da la bienvenida, o null si la persona se oculta o está desactivada. */
export async function welcomeName(db: Db, userId: string, roomId: string): Promise<string | null> {
  return (await describe(db, [userId], roomId))[0]?.nickname ?? null;
}

export const countByRoom = (): Map<string, number> => new Map([...rooms].map(([id, m]) => [id, m.size]));
export const userIdsIn = (roomId: string): string[] => [...(rooms.get(roomId)?.values() ?? [])].flatMap((e) => (e.userId ? [e.userId] : []));
const onlineUserIds = (): string[] => [...new Set([...rooms.keys()].flatMap(userIdsIn))];

export type Person = { nickname: string; username: string | null; avatarUrl: string | null; verified: boolean; role: Exclude<ChatRole, "member"> | null; /** Tiene la cámara encendida en esta sala. */ camera: boolean; status: PresenceStatus; /** Entró con nombre, sin cuenta. */ guest?: boolean; /** Es quien está mirando la lista. */ self?: boolean };

/**
 * Convierte cuentas en lo que se puede enseñar de ellas: quien se oculta o está desactivado no sale; sin Space
 * publicado, solo el nombre. Nunca incluye ids.
 */
async function describe(db: Db, ids: string[], roomId: string | null, selfId: string | null = null): Promise<Person[]> {
  if (ids.length === 0) return [];
  const rows = await db
    .select({ id: users.id, name: users.name, siteRole: users.role, username: spaceProfiles.username, displayName: spaceProfiles.displayName, status: spaceProfiles.status, privacy: spaceProfiles.privacy, badge: spaceProfiles.badgeVerifiedAt, avatarKey: spaceAssets.storageKey })
    .from(users)
    .leftJoin(spaceProfiles, eq(spaceProfiles.userId, users.id))
    .leftJoin(spaceAssets, and(eq(spaceAssets.id, spaceProfiles.avatarAssetId), eq(spaceAssets.status, "ok")))
    .where(inArray(users.id, ids));
  const roles = new Map<string, string | null>();
  if (roomId) {
    for (const m of await db.select().from(roomMembers).where(and(eq(roomMembers.conversationId, roomId), inArray(roomMembers.userId, ids)))) roles.set(m.userId, m.bannedAt ? null : m.role);
  }
  const rank = { admin: 0, boss: 1, moderator: 2, speaker: 3 };
  return rows
    .filter((r) => r.status !== "disabled" && (r.privacy ? { ...DEFAULT_PRIVACY, ...r.privacy }.showOnline : true))
    .map((r): Person => {
      const published = r.status === "published";
      const local = roles.get(r.id);
      return {
        ...(r.id === selfId ? { self: true } : {}),
        nickname: r.displayName ?? r.name,
        username: published ? r.username : null,
        avatarUrl: published && r.avatarKey ? assetUrl(r.avatarKey) : null,
        verified: Boolean(r.badge),
        camera: roomId ? cameraOn(roomId, r.id) : false,
        status: roomId ? statusOf(roomId, r.id) : "online",
        role: r.siteRole === "admin" || r.siteRole === "superadmin" ? "admin" : isRoomRole(local) ? local : null,
      };
    })
    .sort((a, b) => (a.role ? rank[a.role] : 4) - (b.role ? rank[b.role] : 4) || a.nickname.localeCompare(b.nickname));
}

export async function peopleIn(db: Db, roomId: string, viewerId: string | null): Promise<Person[]> {
  const blocked = new Set(viewerId ? await blockedIds(db, viewerId) : []);
  const accounts = await describe(db, userIdsIn(roomId).filter((id) => !blocked.has(id)).slice(0, 100), roomId, viewerId);
  const anonymous = [...(rooms.get(roomId) ?? [])].filter(([, e]) => e.userId === null).map(([key]) => key);
  const guests = (await guestNames(db, anonymous)).map((nickname): Person => ({ nickname, username: null, avatarUrl: null, verified: false, role: null, camera: false, status: "online", guest: true }));
  return [...accounts, ...guests];
}

/** Personas que sigue `viewerId` y están conectadas en alguna sala. */
export async function followedOnline(db: Db, viewerId: string): Promise<Person[]> {
  const online = onlineUserIds();
  if (online.length === 0) return [];
  const rows = await db.select({ id: spaceFollows.followedId }).from(spaceFollows).where(and(eq(spaceFollows.followerId, viewerId), inArray(spaceFollows.followedId, online)));
  return (await describe(db, rows.map((r) => r.id), null)).filter((p) => p.username !== null);
}
