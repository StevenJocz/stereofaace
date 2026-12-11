import { and, eq, gt, isNotNull, ne, sql } from "drizzle-orm";
import type { Db } from "@/lib/db";
import { DomainError } from "@/lib/errors";
import { ForbiddenError, type Actor } from "@/lib/rbac";
import { spaceProfiles } from "@/modules/spaces/schema";
import { normalizeUsername } from "@/modules/spaces/username";
import { recordAudit } from "@/modules/users/audit";
import { users } from "@/modules/users/schema";
import { GENERAL_ID } from "./conversations";
import { publish } from "./hub";
import { assertMaySanction, assertModerator, chatPowers, isRoomRole, userIdOfClient, type RoomRole } from "./roles";
import { chatMembers, chatMutes, conversations, roomMembers } from "./schema";

export const MAX_BOSSES = 3;

const changed = (userId: string) => publish({ type: "me", clientId: `u${userId.replace(/-/g, "")}` });
const memberOf = (roomId: string, userId: string) => and(eq(roomMembers.conversationId, roomId), eq(roomMembers.userId, userId));

/* Expulsiones y equipo de cada sala. Borrar y silenciar viven en service.ts (los usa también el estudio). */

async function accountRole(db: Db, userId: string) {
  const [u] = await db.select({ role: users.role }).from(users).where(eq(users.id, userId));
  if (!u) throw new DomainError("not_found", "Esa cuenta no existe.");
  return u.role;
}

export async function userIdByUsername(db: Db, raw: string): Promise<string> {
  const [p] = await db.select({ userId: spaceProfiles.userId }).from(spaceProfiles).where(sql`lower(${spaceProfiles.username}) = ${normalizeUsername(raw)}`);
  if (!p) throw new DomainError("not_found", "No hay ninguna cuenta con ese @usuario.");
  return p.userId;
}

/** Expulsa de la sala; `everywhere` (solo administradores) expulsa de todas. */
export async function banUser(db: Db, actor: Actor | null, roomId: string, userId: string, opts: { everywhere?: boolean } = {}): Promise<void> {
  await assertMaySanction(db, actor, userId, roomId);
  await accountRole(db, userId);
  const values = { bannedAt: new Date(), bannedBy: actor!.id };
  if (opts.everywhere) {
    if ((await chatPowers(db, actor!, roomId)).role !== "admin") throw new ForbiddenError("chat:ban_everywhere");
    await db.insert(chatMembers).values({ userId, ...values }).onConflictDoUpdate({ target: chatMembers.userId, set: values });
  } else {
    await db.insert(roomMembers).values({ conversationId: roomId, userId, ...values }).onConflictDoUpdate({ target: [roomMembers.conversationId, roomMembers.userId], set: values });
  }
  await recordAudit(db, { userId: actor!.id, action: "chat.ban", entity: "chat", entityId: userId, diff: { roomId, everywhere: opts.everywhere === true } });
  changed(userId);
}

export async function unbanUser(db: Db, actor: Actor | null, roomId: string, userId: string): Promise<void> {
  const mine = await assertModerator(db, actor, roomId);
  const [everywhere] = await db.select({ bannedAt: chatMembers.bannedAt }).from(chatMembers).where(eq(chatMembers.userId, userId));
  if (everywhere?.bannedAt) {
    if (mine.role !== "admin") throw new DomainError("chat_protected", "Solo un administrador readmite a quien fue expulsado de todas las salas.");
    await db.update(chatMembers).set({ bannedAt: null, bannedBy: null }).where(eq(chatMembers.userId, userId));
  }
  await db.update(roomMembers).set({ bannedAt: null, bannedBy: null }).where(memberOf(roomId, userId));
  await recordAudit(db, { userId: actor!.id, action: "chat.unban", entity: "chat", entityId: userId, diff: { roomId } });
  changed(userId);
}

/** Da o quita un rango en una sala. Solo se puede dar y quitar lo que está en `assignable`. */
export async function setRoomRole(db: Db, actor: Actor | null, roomId: string, userId: string, role: RoomRole | null): Promise<void> {
  const mine = actor ? await chatPowers(db, actor, roomId) : null;
  if (!mine?.assignable.length) throw new ForbiddenError("chat:roles");
  if (role && !mine.assignable.includes(role)) throw new ForbiddenError("chat:roles");
  if ((await accountRole(db, userId)).endsWith("admin") && mine.role !== "admin") throw new ForbiddenError("chat:roles");
  await db.transaction(async (tx) => {
    // Bloquea la fila de la sala: dos nombramientos a la vez no pueden saltarse el tope de jefes.
    const [room] = await tx.select({ kind: conversations.kind }).from(conversations).where(eq(conversations.id, roomId)).for("update");
    if (room?.kind !== "room") throw new DomainError("not_found", "Esa sala no existe.");
    const [current] = await tx.select({ role: roomMembers.role }).from(roomMembers).where(memberOf(roomId, userId));
    if (isRoomRole(current?.role) && !mine.assignable.includes(current.role)) throw new ForbiddenError("chat:roles");
    if (role === "boss") {
      const bosses = await tx.select({ id: roomMembers.userId }).from(roomMembers).where(and(eq(roomMembers.conversationId, roomId), eq(roomMembers.role, "boss"), ne(roomMembers.userId, userId)));
      if (bosses.length >= MAX_BOSSES) throw new DomainError("room_boss_limit", `Una sala puede tener hasta ${MAX_BOSSES} jefes: quita uno primero.`);
    }
    await tx.insert(roomMembers).values({ conversationId: roomId, userId, role }).onConflictDoUpdate({ target: [roomMembers.conversationId, roomMembers.userId], set: { role } });
  });
  await recordAudit(db, { userId: actor!.id, action: "chat.role", entity: "chat", entityId: userId, diff: { roomId, role } });
  changed(userId);
  publish({ type: "presence", roomId });
}

export type TeamMember = { id: string; nickname: string; username: string | null; role: RoomRole };

/** El equipo de la sala, para quien la modera. */
export async function listTeam(db: Db, actor: Actor | null, roomId: string): Promise<TeamMember[]> {
  await assertModerator(db, actor, roomId);
  const rows = await db
    .select({ id: users.id, name: users.name, displayName: spaceProfiles.displayName, username: spaceProfiles.username, role: roomMembers.role })
    .from(roomMembers)
    .innerJoin(users, eq(users.id, roomMembers.userId))
    .leftJoin(spaceProfiles, eq(spaceProfiles.userId, users.id))
    .where(and(eq(roomMembers.conversationId, roomId), isNotNull(roomMembers.role)));
  const order = { boss: 0, moderator: 1, speaker: 2 };
  return rows
    .flatMap((r) => (isRoomRole(r.role) ? [{ id: r.id, nickname: r.displayName ?? r.name, username: r.username, role: r.role }] : []))
    .sort((a, b) => order[a.role] - order[b.role] || a.nickname.localeCompare(b.nickname));
}

export type Sanctioned = { userId: string; nickname: string; banned: boolean; mutedUntil: string | null };

/**
 * Personas expulsadas o silenciadas ahora mismo en la sala, para readmitirlas. Las sanciones que valen en todas las
 * salas se ven desde General (y las ve el administrador desde cualquiera).
 */
export async function listSanctioned(db: Db, actor: Actor | null, roomId: string = GENERAL_ID, now: Date = new Date()): Promise<Sanctioned[]> {
  const mine = await assertModerator(db, actor, roomId);
  const byUser = new Map<string, { banned: boolean; mutedUntil: string | null }>();
  const add = (userId: string, patch: { banned?: boolean; mutedUntil?: string }) => byUser.set(userId, { banned: false, mutedUntil: null, ...byUser.get(userId), ...patch });
  const local = await db.select().from(roomMembers).where(eq(roomMembers.conversationId, roomId));
  for (const m of local) {
    if (m.bannedAt) add(m.userId, { banned: true });
    if (m.mutedUntil && m.mutedUntil > now) add(m.userId, { mutedUntil: m.mutedUntil.toISOString() });
  }
  if (roomId === GENERAL_ID || mine.role === "admin") {
    for (const b of await db.select({ userId: chatMembers.userId }).from(chatMembers).where(isNotNull(chatMembers.bannedAt))) add(b.userId, { banned: true });
    for (const m of await db.select().from(chatMutes).where(gt(chatMutes.until, now))) {
      const userId = userIdOfClient(m.clientId);
      if (userId) add(userId, { mutedUntil: m.until.toISOString() });
    }
  }
  const out: Sanctioned[] = [];
  for (const [userId, state] of byUser) {
    const [u] = await db
      .select({ name: users.name, displayName: spaceProfiles.displayName })
      .from(users)
      .leftJoin(spaceProfiles, eq(spaceProfiles.userId, users.id))
      .where(eq(users.id, userId));
    if (u) out.push({ userId, nickname: u.displayName ?? u.name, ...state });
  }
  return out;
}
