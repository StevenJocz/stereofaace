import { eq } from "drizzle-orm";
import type { Db } from "@/lib/db";
import { can, type Actor } from "@/lib/rbac";
import { chatMembers } from "./schema";

export type ChatRole = "admin" | "moderator" | "speaker" | "member";
export type ChatPowers = { role: ChatRole; canModerate: boolean; canAnnounce: boolean; canManageRoles: boolean; canSpeakRestricted: boolean };

/** Qué puede hacer una cuenta en el chat. Los administradores del sitio lo son del chat; el estudio conserva su moderación. */
export async function chatPowers(db: Db, user: Actor): Promise<ChatPowers> {
  const [member] = await db.select().from(chatMembers).where(eq(chatMembers.userId, user.id));
  const role: ChatRole =
    user.role === "superadmin" || user.role === "admin" ? "admin" : member?.role === "moderator" || member?.role === "speaker" ? member.role : "member";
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
