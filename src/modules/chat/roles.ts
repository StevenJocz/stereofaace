import { eq } from "drizzle-orm";
import type { Db } from "@/lib/db";
import { DomainError } from "@/lib/errors";
import { can, ForbiddenError, type Actor } from "@/lib/rbac";
import { users } from "@/modules/users/schema";
import { chatMembers } from "./schema";

export type ChatRole = "admin" | "moderator" | "speaker" | "member";
export type ChatPowers = { role: ChatRole; canModerate: boolean; canAnnounce: boolean; canManageRoles: boolean; canSpeakRestricted: boolean };

/** Qué puede hacer una cuenta en el chat. Los administradores del sitio lo son del chat; el estudio conserva su moderación. */
export async function chatPowers(db: Db, user: Actor): Promise<ChatPowers> {
  const [member] = await db.select().from(chatMembers).where(eq(chatMembers.userId, user.id));
  const role: ChatRole =
    user.role === "superadmin" || user.role === "admin" ? "admin" : member?.role === "moderator" || member?.role === "speaker" ? member.role : "member";
  // Una expulsión quita todos los poderes (a los administradores no se les expulsa).
  if (member?.bannedAt && role !== "admin") return { role: "member", canModerate: false, canAnnounce: false, canManageRoles: false, canSpeakRestricted: false };
  const studio = can(user.role, "studio:update");
  return {
    role,
    canModerate: role === "admin" || role === "moderator" || studio,
    canAnnounce: role === "admin" || role === "speaker",
    canManageRoles: role === "admin",
    canSpeakRestricted: role !== "member" || studio,
  };
}

/** El identificador de chat de una cuenta es «u» + su id sin guiones; esto lo revierte. */
export function userIdOfClient(clientId: string): string | null {
  const m = /^u([0-9a-f]{8})([0-9a-f]{4})([0-9a-f]{4})([0-9a-f]{4})([0-9a-f]{12})$/i.exec(clientId);
  return m ? m.slice(1).join("-") : null;
}

/**
 * ¿Puede `actor` silenciar o expulsar a `targetUserId`? Nadie sanciona a un administrador ni a sí mismo; a un moderador
 * o locutor solo un administrador. Sin cuenta detrás (mensajes antiguos), basta con poder moderar.
 */
export async function assertMaySanction(db: Db, actor: Actor | null, targetUserId: string | null): Promise<void> {
  const mine = await assertModerator(db, actor);
  if (!targetUserId) return;
  const [target] = await db.select({ id: users.id, role: users.role }).from(users).where(eq(users.id, targetUserId));
  if (!target) return;
  const theirs = await chatPowers(db, target);
  const staff = theirs.role === "moderator" || can(target.role, "studio:update");
  if (target.id === actor!.id || theirs.role === "admin" || (staff && !mine.canManageRoles)) throw new DomainError("chat_protected", "No puedes sancionar a esa persona.");
}

export async function assertModerator(db: Db, actor: Actor | null): Promise<ChatPowers> {
  const powers = actor ? await chatPowers(db, actor) : null;
  if (!powers?.canModerate) throw new ForbiddenError("chat:moderate");
  return powers;
}
