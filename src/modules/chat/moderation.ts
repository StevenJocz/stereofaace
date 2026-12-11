import { eq, gt, isNotNull } from "drizzle-orm";
import type { Db } from "@/lib/db";
import { DomainError } from "@/lib/errors";
import { ForbiddenError, type Actor } from "@/lib/rbac";
import { spaceProfiles } from "@/modules/spaces/schema";
import { recordAudit } from "@/modules/users/audit";
import { users } from "@/modules/users/schema";
import { publish } from "./hub";
import { assertMaySanction, assertModerator, chatPowers, userIdOfClient } from "./roles";
import { chatMembers, chatMutes } from "./schema";

const changed = (userId: string) => publish({ type: "me", clientId: `u${userId.replace(/-/g, "")}` });

/* Expulsiones y nombramientos del chat. Borrar y silenciar viven en service.ts (los usa también el estudio). */

async function assertAccount(db: Db, userId: string) {
  const [u] = await db.select({ id: users.id }).from(users).where(eq(users.id, userId));
  if (!u) throw new DomainError("not_found", "Esa cuenta no existe.");
}

export async function banUser(db: Db, actor: Actor | null, userId: string): Promise<void> {
  await assertMaySanction(db, actor, userId);
  await assertAccount(db, userId);
  const values = { bannedAt: new Date(), bannedBy: actor!.id };
  await db.insert(chatMembers).values({ userId, ...values }).onConflictDoUpdate({ target: chatMembers.userId, set: values });
  await recordAudit(db, { userId: actor!.id, action: "chat.ban", entity: "chat", entityId: userId });
  changed(userId);
}

export async function unbanUser(db: Db, actor: Actor | null, userId: string): Promise<void> {
  await assertModerator(db, actor);
  await db.update(chatMembers).set({ bannedAt: null, bannedBy: null }).where(eq(chatMembers.userId, userId));
  await recordAudit(db, { userId: actor!.id, action: "chat.unban", entity: "chat", entityId: userId });
  changed(userId);
}

export async function setChatRole(db: Db, actor: Actor | null, userId: string, role: "moderator" | "speaker" | null): Promise<void> {
  if (!actor || !(await chatPowers(db, actor)).canManageRoles) throw new ForbiddenError("chat:roles");
  await assertAccount(db, userId);
  await db.insert(chatMembers).values({ userId, role }).onConflictDoUpdate({ target: chatMembers.userId, set: { role } });
  await recordAudit(db, { userId: actor.id, action: "chat.role", entity: "chat", entityId: userId, diff: { role } });
  changed(userId);
}

export type Sanctioned = { userId: string; nickname: string; banned: boolean; mutedUntil: string | null };

/** Personas expulsadas o silenciadas ahora mismo, para readmitirlas. */
export async function listSanctioned(db: Db, actor: Actor | null, now: Date = new Date()): Promise<Sanctioned[]> {
  await assertModerator(db, actor);
  const banned = await db.select({ userId: chatMembers.userId }).from(chatMembers).where(isNotNull(chatMembers.bannedAt));
  const muted = await db.select({ clientId: chatMutes.clientId, until: chatMutes.until }).from(chatMutes).where(gt(chatMutes.until, now));
  const byUser = new Map<string, { banned: boolean; mutedUntil: string | null }>();
  for (const b of banned) byUser.set(b.userId, { banned: true, mutedUntil: null });
  for (const m of muted) {
    const userId = userIdOfClient(m.clientId);
    if (userId) byUser.set(userId, { banned: byUser.get(userId)?.banned ?? false, mutedUntil: m.until.toISOString() });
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
