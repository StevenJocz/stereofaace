import { and, asc, eq, isNull, max } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "@/lib/db";
import { DomainError } from "@/lib/errors";
import { assertCan, type Actor } from "@/lib/rbac";
import { recordAudit } from "@/modules/users/audit";
import { GENERAL_ID } from "./conversations";
import { publish } from "./hub";
import { conversations } from "./schema";

export type Room = {
  id: string;
  slug: string;
  title: string;
  frequency: string | null;
  description: string | null;
  rules: string | null;
  /** Mensajes fijos que pone la administración. */
  pinned: string[];
  publicRead: boolean;
  speakersOnly: boolean;
  position: number;
  archived: boolean;
};

export const MAX_PINNED = 5;
const pinnedLines = (text: string) => text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);

const roomSchema = z.object({
  title: z.string().trim().min(2, "El nombre tiene de 2 a 40 letras").max(40, "El nombre tiene de 2 a 40 letras"),
  slug: z.string().trim().regex(/^[a-z0-9-]{2,30}$/, "La dirección usa de 2 a 30 minúsculas, números o guiones"),
  frequency: z.string().trim().regex(/^\d{2,3}\.\d$/, "La frecuencia es como 94.5"),
  description: z.string().trim().max(200, "La descripción admite 200 letras").default(""),
  rules: z.string().trim().max(500, "Las reglas admiten 500 letras").default(""),
  publicRead: z.boolean().default(true),
  // Llega como texto del formulario: un mensaje por línea.
  pinned: z
    .string()
    .default("")
    .transform(pinnedLines)
    .refine((list) => list.length <= MAX_PINNED, `Como mucho ${MAX_PINNED} mensajes fijos`)
    .refine((list) => list.every((m) => m.length <= 200), "Cada mensaje fijo admite 200 letras"),
});

const toRoom = (c: typeof conversations.$inferSelect): Room => ({
  id: c.id,
  slug: c.slug ?? c.id,
  title: c.title,
  frequency: c.frequency,
  description: c.description,
  rules: c.rules,
  pinned: pinnedLines(c.pinned ?? ""),
  publicRead: c.publicRead,
  speakersOnly: c.speakersOnly,
  position: c.position,
  archived: c.archivedAt !== null,
});

/** Salas en su orden. Sin sesión solo las visibles para visitantes; las archivadas solo si se piden (panel). */
export async function listRooms(db: Db, q: { signedIn: boolean; includeArchived?: boolean }): Promise<Room[]> {
  const rows = await db
    .select()
    .from(conversations)
    .where(and(eq(conversations.kind, "room"), q.includeArchived ? undefined : isNull(conversations.archivedAt), q.signedIn ? undefined : eq(conversations.publicRead, true)))
    .orderBy(asc(conversations.position), asc(conversations.title));
  return rows.map(toRoom);
}

/** Puerta de entrada por dirección: archivada, inexistente o de otro tipo «no existe». */
export async function getRoom(db: Db, slug: string, q: { signedIn: boolean }): Promise<Room> {
  const [c] = await db.select().from(conversations).where(eq(conversations.slug, slug));
  if (!c || c.kind !== "room" || c.archivedAt) throw new DomainError("not_found", "Esa sala no existe.");
  if (!c.publicRead && !q.signedIn) throw new DomainError("auth_required", "Entra a tu cuenta para ver esta sala.");
  return toRoom(c);
}

/** La sala abierta para quien mira, o nulo si ya no puede verla (archivada o dejó de ser pública). */
export async function openRoom(db: Db, id: string, q: { signedIn: boolean }): Promise<Room | null> {
  const [c] = await db.select().from(conversations).where(eq(conversations.id, id));
  return c && c.kind === "room" && !c.archivedAt && (c.publicRead || q.signedIn) ? toRoom(c) : null;
}

async function assertSlugFree(db: Db, slug: string, ownId?: string) {
  const [other] = await db.select({ id: conversations.id }).from(conversations).where(eq(conversations.slug, slug));
  if (other && other.id !== ownId) throw new DomainError("room_exists", "Ya hay una sala con esa dirección.");
}

async function roomById(db: Db, id: string) {
  const [c] = await db.select().from(conversations).where(and(eq(conversations.id, id), eq(conversations.kind, "room")));
  if (!c) throw new DomainError("not_found", "Esa sala no existe.");
  return c;
}

export async function createRoom(db: Db, actor: Actor | null, raw: unknown): Promise<Room> {
  assertCan(actor, "room:manage");
  const v = roomSchema.parse(raw);
  await assertSlugFree(db, v.slug);
  const [{ last }] = await db.select({ last: max(conversations.position) }).from(conversations).where(eq(conversations.kind, "room"));
  const [row] = await db
    .insert(conversations)
    .values({ ...v, description: v.description || null, rules: v.rules || null, pinned: v.pinned.join("\n") || null, kind: "room", position: (last ?? -1) + 1 })
    .returning();
  await recordAudit(db, { userId: actor.id, action: "room.create", entity: "room", entityId: row.id, diff: v });
  return toRoom(row);
}

export async function updateRoom(db: Db, actor: Actor | null, id: string, raw: unknown): Promise<void> {
  assertCan(actor, "room:manage");
  const v = roomSchema.parse(raw);
  const current = await roomById(db, id);
  // La dirección de General es fija: el panel flotante y las rutas sin sala la usan.
  const slug = current.id === GENERAL_ID ? (current.slug ?? "general") : v.slug;
  await assertSlugFree(db, slug, id);
  await db.update(conversations).set({ ...v, slug, description: v.description || null, rules: v.rules || null, pinned: v.pinned.join("\n") || null }).where(eq(conversations.id, id));
  await recordAudit(db, { userId: actor.id, action: "room.update", entity: "room", entityId: id, diff: v });
  publish({ type: "state", roomId: id });
}

export async function setRoomArchived(db: Db, actor: Actor | null, id: string, archived: boolean): Promise<void> {
  assertCan(actor, "room:manage");
  await roomById(db, id);
  if (id === GENERAL_ID) throw new DomainError("room_protected", "La sala General no se puede archivar.");
  await db.update(conversations).set({ archivedAt: archived ? new Date() : null }).where(eq(conversations.id, id));
  await recordAudit(db, { userId: actor.id, action: archived ? "room.archive" : "room.restore", entity: "room", entityId: id });
  publish({ type: "state", roomId: id });
}

/** Sube (-1) o baja (1) una sala en la lista. */
export async function moveRoom(db: Db, actor: Actor | null, id: string, step: -1 | 1): Promise<void> {
  assertCan(actor, "room:manage");
  const rooms = await listRooms(db, { signedIn: true, includeArchived: true });
  const from = rooms.findIndex((r) => r.id === id);
  const to = from + step;
  if (from < 0 || to < 0 || to >= rooms.length) return;
  [rooms[from], rooms[to]] = [rooms[to], rooms[from]];
  // Se renumeran todas: así dos posiciones repetidas no dejan el orden a medias.
  for (const [position, room] of rooms.entries()) await db.update(conversations).set({ position }).where(eq(conversations.id, room.id));
  await recordAudit(db, { userId: actor.id, action: "room.move", entity: "room", entityId: id, diff: { step } });
}
