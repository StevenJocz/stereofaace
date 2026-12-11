import { and, eq } from "drizzle-orm";
import type { Db } from "@/lib/db";
import { DomainError } from "@/lib/errors";
import { can, ForbiddenError, type Actor } from "@/lib/rbac";
import { users } from "@/modules/users/schema";
import { GENERAL_ID } from "./conversations";
import { chatMembers, roomMembers } from "./schema";

export type RoomRole = "boss" | "moderator" | "speaker";
export type ChatRole = "admin" | RoomRole | "member";
/** `assignable`: los rangos que esta persona puede dar o quitar en la sala. */
export type ChatPowers = { role: ChatRole; canModerate: boolean; canAnnounce: boolean; assignable: RoomRole[]; canSpeakRestricted: boolean };

export const isRoomRole = (v: unknown): v is RoomRole => v === "boss" || v === "moderator" || v === "speaker";
const isSiteAdmin = (role: Actor["role"]) => role === "superadmin" || role === "admin";

/**
 * Qué puede hacer una cuenta en una sala. Los administradores del sitio lo pueden todo en todas; el equipo de una sala
 * solo en la suya; el personal del estudio conserva su moderación en General, la sala de la radio.
 */
export async function chatPowers(db: Db, user: Actor, roomId: string = GENERAL_ID): Promise<ChatPowers> {
  if (isSiteAdmin(user.role)) return { role: "admin", canModerate: true, canAnnounce: true, assignable: ["boss", "moderator", "speaker"], canSpeakRestricted: true };
  const [everywhere] = await db.select({ bannedAt: chatMembers.bannedAt }).from(chatMembers).where(eq(chatMembers.userId, user.id));
  const [member] = await db.select({ role: roomMembers.role, bannedAt: roomMembers.bannedAt }).from(roomMembers).where(and(eq(roomMembers.conversationId, roomId), eq(roomMembers.userId, user.id)));
  // Una expulsión quita todos los poderes (a los administradores no se les expulsa).
  if (everywhere?.bannedAt || member?.bannedAt) return { role: "member", canModerate: false, canAnnounce: false, assignable: [], canSpeakRestricted: false };
  const role: ChatRole = isRoomRole(member?.role) ? member.role : "member";
  const studio = roomId === GENERAL_ID && can(user.role, "studio:update");
  return {
    role,
    canModerate: role === "boss" || role === "moderator" || studio,
    canAnnounce: role === "boss" || role === "speaker",
    assignable: role === "boss" ? ["moderator", "speaker"] : [],
    canSpeakRestricted: role !== "member" || studio,
  };
}

/** El identificador de chat de una cuenta es «u» + su id sin guiones; esto lo revierte. */
export function userIdOfClient(clientId: string): string | null {
  const m = /^u([0-9a-f]{8})([0-9a-f]{4})([0-9a-f]{4})([0-9a-f]{4})([0-9a-f]{12})$/i.exec(clientId);
  return m ? m.slice(1).join("-") : null;
}

/**
 * ¿Puede `actor` silenciar o expulsar a `targetUserId` en esa sala? Nadie sanciona a un administrador ni a sí mismo; a un
 * jefe solo un administrador; a un moderador (o locutor, en General) un administrador o un jefe. Sin cuenta detrás
 * (mensajes antiguos), basta con poder moderar.
 */
export async function assertMaySanction(db: Db, actor: Actor | null, targetUserId: string | null, roomId: string = GENERAL_ID): Promise<void> {
  const mine = await assertModerator(db, actor, roomId);
  if (!targetUserId) return;
  const [target] = await db.select({ id: users.id, role: users.role }).from(users).where(eq(users.id, targetUserId));
  if (!target) return;
  const theirs = await chatPowers(db, target, roomId);
  const chief = mine.role === "admin" || mine.role === "boss";
  const staff = theirs.role === "moderator" || (roomId === GENERAL_ID && can(target.role, "studio:update"));
  if (target.id === actor!.id || theirs.role === "admin" || (theirs.role === "boss" && mine.role !== "admin") || (staff && !chief))
    throw new DomainError("chat_protected", "No puedes sancionar a esa persona.");
}

export async function assertModerator(db: Db, actor: Actor | null, roomId: string = GENERAL_ID): Promise<ChatPowers> {
  const powers = actor ? await chatPowers(db, actor, roomId) : null;
  if (!powers?.canModerate) throw new ForbiddenError("chat:moderate");
  return powers;
}
