import { and, eq, inArray } from "drizzle-orm";
import type { Db } from "@/lib/db";
import { spaceAssets, spaceFollows, spaceProfiles, DEFAULT_PRIVACY } from "@/modules/spaces/schema";
import { assetUrl } from "@/modules/spaces/profile";
import { users } from "@/modules/users/schema";
import { blockedIds } from "./blocks";
import { isRoomRole, type ChatRole } from "./roles";
import { roomMembers } from "./schema";

/**
 * Quién tiene abierta cada sala ahora mismo. Vive en la memoria del proceso (como los avisos en vivo) y no guarda
 * historial. `key` es el id de la cuenta o, sin sesión, la dirección: así cada quien cuenta una vez por sala.
 */
type Entry = { count: number; userId: string | null };
const g = globalThis as unknown as { __sfPresence?: Map<string, Map<string, Entry>> };
const rooms = (g.__sfPresence ??= new Map<string, Map<string, Entry>>());

export function join(roomId: string, key: string, userId: string | null): () => void {
  const room = rooms.get(roomId) ?? new Map<string, Entry>();
  rooms.set(roomId, room);
  const entry = room.get(key) ?? { count: 0, userId };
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

export const countByRoom = (): Map<string, number> => new Map([...rooms].map(([id, m]) => [id, m.size]));
export const userIdsIn = (roomId: string): string[] => [...(rooms.get(roomId)?.values() ?? [])].flatMap((e) => (e.userId ? [e.userId] : []));
const onlineUserIds = (): string[] => [...new Set([...rooms.keys()].flatMap(userIdsIn))];

export type Person = { nickname: string; username: string | null; avatarUrl: string | null; verified: boolean; role: Exclude<ChatRole, "member"> | null };

/**
 * Convierte cuentas en lo que se puede enseñar de ellas: quien se oculta o está desactivado no sale; sin Space
 * publicado, solo el nombre. Nunca incluye ids.
 */
async function describe(db: Db, ids: string[], roomId: string | null): Promise<Person[]> {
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
        nickname: r.displayName ?? r.name,
        username: published ? r.username : null,
        avatarUrl: published && r.avatarKey ? assetUrl(r.avatarKey) : null,
        verified: Boolean(r.badge),
        role: r.siteRole === "admin" || r.siteRole === "superadmin" ? "admin" : isRoomRole(local) ? local : null,
      };
    })
    .sort((a, b) => (a.role ? rank[a.role] : 4) - (b.role ? rank[b.role] : 4) || a.nickname.localeCompare(b.nickname));
}

export async function peopleIn(db: Db, roomId: string, viewerId: string | null): Promise<Person[]> {
  const blocked = new Set(viewerId ? await blockedIds(db, viewerId) : []);
  return describe(db, userIdsIn(roomId).filter((id) => !blocked.has(id)).slice(0, 100), roomId);
}

/** Personas que sigue `viewerId` y están conectadas en alguna sala. */
export async function followedOnline(db: Db, viewerId: string): Promise<Person[]> {
  const online = onlineUserIds();
  if (online.length === 0) return [];
  const rows = await db.select({ id: spaceFollows.followedId }).from(spaceFollows).where(and(eq(spaceFollows.followerId, viewerId), inArray(spaceFollows.followedId, online)));
  return (await describe(db, rows.map((r) => r.id), null)).filter((p) => p.username !== null);
}
