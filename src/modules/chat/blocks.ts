import { and, asc, eq, or } from "drizzle-orm";
import type { Db } from "@/lib/db";
import { DomainError } from "@/lib/errors";
import { spaceFollows, spaceProfiles } from "@/modules/spaces/schema";
import { users } from "@/modules/users/schema";
import { publish } from "./hub";
import { userBlocks } from "./schema";
import { resolveTarget, type Target } from "./targets";

const changed = (userId: string) => publish({ type: "blocks", clientId: `u${userId.replace(/-/g, "")}` });

/** A quién bloqueó esta persona. */
export async function blockedIds(db: Db, userId: string): Promise<string[]> {
  const rows = await db.select({ id: userBlocks.blockedId }).from(userBlocks).where(eq(userBlocks.blockerId, userId));
  return rows.map((r) => r.id);
}

/** Bloquear oculta lo que escribe y rompe el seguimiento en los dos sentidos. No se le avisa. */
export async function block(db: Db, userId: string, target: Target): Promise<void> {
  const other = (await resolveTarget(db, userId, target)).userId;
  if (other === userId) throw new DomainError("self_block", "No puedes bloquearte a ti.");
  await db.insert(userBlocks).values({ blockerId: userId, blockedId: other }).onConflictDoNothing();
  await db.delete(spaceFollows).where(or(and(eq(spaceFollows.followerId, userId), eq(spaceFollows.followedId, other)), and(eq(spaceFollows.followerId, other), eq(spaceFollows.followedId, userId))));
  changed(userId);
}

export async function unblock(db: Db, userId: string, blockId: number): Promise<void> {
  await db.delete(userBlocks).where(and(eq(userBlocks.id, blockId), eq(userBlocks.blockerId, userId)));
  changed(userId);
}

export async function listBlocked(db: Db, userId: string): Promise<{ id: number; nickname: string }[]> {
  const rows = await db
    .select({ id: userBlocks.id, name: users.name, displayName: spaceProfiles.displayName })
    .from(userBlocks)
    .innerJoin(users, eq(users.id, userBlocks.blockedId))
    .leftJoin(spaceProfiles, eq(spaceProfiles.userId, users.id))
    .where(eq(userBlocks.blockerId, userId))
    .orderBy(asc(userBlocks.id));
  return rows.map((r) => ({ id: r.id, nickname: r.displayName ?? r.name }));
}
