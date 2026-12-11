import { and, eq, sql } from "drizzle-orm";
import type { Db } from "@/lib/db";
import { DomainError } from "@/lib/errors";
import { spaceProfiles } from "@/modules/spaces/schema";
import { normalizeUsername } from "@/modules/spaces/username";
import { openRoom } from "./rooms";
import { messages } from "./schema";

/** Cómo señala el navegador a una persona sin conocer su id: por un mensaje suyo o por su @usuario. */
export type Target = { message: number } | { username: string };

const missing = () => new DomainError("not_found", "No encontramos a esa persona.");

export async function resolveTarget(db: Db, viewerId: string | null, target: Target): Promise<{ userId: string; nickname: string | null }> {
  if ("message" in target) {
    const [m] = await db.select({ userId: messages.authorId, nickname: messages.nickname, roomId: messages.conversationId }).from(messages).where(and(eq(messages.seq, target.message)));
    // Solo mensajes de salas que quien pregunta puede leer.
    if (!m?.userId || !(await openRoom(db, m.roomId, { signedIn: viewerId !== null }))) throw missing();
    return { userId: m.userId, nickname: m.nickname };
  }
  const [p] = await db.select({ userId: spaceProfiles.userId, status: spaceProfiles.status }).from(spaceProfiles).where(sql`lower(${spaceProfiles.username}) = ${normalizeUsername(target.username)}`);
  if (!p || p.status !== "published") throw missing();
  return { userId: p.userId, nickname: null };
}
