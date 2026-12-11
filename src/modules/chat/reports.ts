import { and, desc, eq, inArray, isNotNull, isNull, or } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "@/lib/db";
import { DomainError } from "@/lib/errors";
import { can, ForbiddenError, type Actor } from "@/lib/rbac";
import { REPORT_REASONS } from "@/modules/spaces/schema";
import { recordAudit } from "@/modules/users/audit";
import { GENERAL_ID } from "./conversations";
import { openRoom } from "./rooms";
import { assertModerator } from "./roles";
import { chatMembers, conversations, messageReports, messages, roomMembers } from "./schema";

const reportSchema = z.object({
  messageId: z.number().int().positive(),
  reason: z.enum(REPORT_REASONS, "Elige un motivo"),
  detail: z.string().trim().max(300, "El detalle admite 300 letras").optional(),
});

const missing = () => new DomainError("not_found", "Ese mensaje ya no existe.");

/** Un reporte por persona y mensaje: repetirlo no hace nada. */
export async function reportMessage(db: Db, userId: string, raw: unknown): Promise<void> {
  const v = reportSchema.parse(raw);
  const [m] = await db.select({ id: messages.id, roomId: messages.conversationId }).from(messages).where(and(eq(messages.seq, v.messageId), isNull(messages.deletedAt)));
  if (!m || !(await openRoom(db, m.roomId, { signedIn: true }))) throw missing();
  await db.insert(messageReports).values({ messageId: m.id, reporterId: userId, reason: v.reason, detail: v.detail || null }).onConflictDoNothing();
}

/** Salas cuyos reportes puede atender esa persona; nulo = todas. */
async function moderatedRooms(db: Db, actor: Actor): Promise<string[] | null> {
  if (actor.role === "admin" || actor.role === "superadmin") return null;
  const [banned] = await db.select({ x: chatMembers.userId }).from(chatMembers).where(and(eq(chatMembers.userId, actor.id), isNotNull(chatMembers.bannedAt)));
  if (banned) return [];
  const rows = await db
    .select({ id: roomMembers.conversationId })
    .from(roomMembers)
    .where(and(eq(roomMembers.userId, actor.id), isNull(roomMembers.bannedAt), or(eq(roomMembers.role, "boss"), eq(roomMembers.role, "moderator"))));
  const ids = rows.map((r) => r.id);
  if (can(actor.role, "studio:update")) ids.push(GENERAL_ID);
  return ids;
}

export type MessageReport = { id: string; messageId: number; room: string; slug: string | null; nickname: string; body: string | null; reason: string; detail: string | null; at: string };

export async function listMessageReports(db: Db, actor: Actor | null): Promise<MessageReport[]> {
  const rooms = actor ? await moderatedRooms(db, actor) : [];
  if (rooms && rooms.length === 0) throw new ForbiddenError("chat:reports");
  const rows = await db
    .select({ id: messageReports.id, messageId: messages.seq, room: conversations.title, slug: conversations.slug, nickname: messages.nickname, body: messages.body, reason: messageReports.reason, detail: messageReports.detail, at: messageReports.createdAt })
    .from(messageReports)
    .innerJoin(messages, eq(messages.id, messageReports.messageId))
    .innerJoin(conversations, eq(conversations.id, messages.conversationId))
    .where(and(eq(messageReports.status, "open"), eq(conversations.kind, "room"), rooms ? inArray(messages.conversationId, rooms) : undefined))
    .orderBy(desc(messageReports.createdAt))
    .limit(100);
  return rows.map((r) => ({ ...r, at: r.at.toISOString() }));
}

export async function closeMessageReport(db: Db, actor: Actor | null, id: string): Promise<void> {
  const [r] = await db
    .select({ roomId: messages.conversationId })
    .from(messageReports)
    .innerJoin(messages, eq(messages.id, messageReports.messageId))
    .where(eq(messageReports.id, id));
  if (!r) throw new DomainError("not_found", "Ese reporte no existe.");
  await assertModerator(db, actor, r.roomId);
  await db.update(messageReports).set({ status: "closed" }).where(eq(messageReports.id, id));
  await recordAudit(db, { userId: actor!.id, action: "chat.report_close", entity: "chat", entityId: id });
}
