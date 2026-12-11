import { randomUUID } from "node:crypto";
import { and, asc, count, eq, gt, lte } from "drizzle-orm";
import type { Db } from "@/lib/db";
import { DomainError } from "@/lib/errors";
import { ForbiddenError } from "@/lib/rbac";
import { readStoredMedia, removeStoredMedia, storeBytesAtomically } from "@/modules/media/storage";
import { validateImageUpload } from "@/modules/media/validation";
import { spaceProfiles } from "@/modules/spaces/schema";
import { recordAudit } from "@/modules/users/audit";
import type { SessionUser } from "@/modules/users/auth";
import { users } from "@/modules/users/schema";
import { blockedIds } from "./blocks";
import { openRoom } from "./rooms";
import { chatPowers, type ChatPowers } from "./roles";
import { conversations, roomStories } from "./schema";
import { assertNotMuted, getChatConfig, LINK } from "./service";
import { validateGifBytes } from "./user-gifs";

/** Lo que admite Nginx hoy en una petición ronda los 2 MB. */
export const MAX_STORY_BYTES = 1_800_000;
export const MAX_STORY_TEXT = 200;
export const MAX_ACTIVE_STORIES = 5;
const LIFE_MS = 24 * 3600_000;

type Rank = Exclude<ChatPowers["role"], "member">;
export type Story = { id: string; /** Mismo número = misma persona. */ group: number; nickname: string; role: Rank; text: string | null; imageUrl: string | null; at: string; mine: boolean; canDelete: boolean };

const clientOf = (userId: string) => `u${userId.replace(/-/g, "")}`;

async function readable(db: Db, roomId: string, viewerId: string | null): Promise<void> {
  if (await openRoom(db, roomId, { signedIn: viewerId !== null })) return;
  const [c] = await db.select({ kind: conversations.kind, archivedAt: conversations.archivedAt }).from(conversations).where(eq(conversations.id, roomId));
  if (c?.kind === "room" && !c.archivedAt) throw new DomainError("auth_required", "Entra a tu cuenta para ver esta sala.");
  throw new DomainError("not_found", "Esa sala no existe.");
}

async function userOf(db: Db, id: string) {
  const [u] = await db.select({ id: users.id, role: users.role, name: users.name, displayName: spaceProfiles.displayName }).from(users).leftJoin(spaceProfiles, eq(spaceProfiles.userId, users.id)).where(eq(users.id, id));
  return u;
}

const rankIn = async (db: Db, user: { id: string; role: SessionUser["role"] }, roomId: string): Promise<Rank | null> => {
  const { role } = await chatPowers(db, user, roomId);
  return role === "member" ? null : role;
};

/** Su autor; jefes y administradores; un moderador, salvo las de un jefe o un administrador. */
function mayDelete(viewer: { id: string; rank: Rank | null } | null, authorId: string, authorRank: Rank | null): boolean {
  if (!viewer) return false;
  if (viewer.id === authorId || viewer.rank === "admin" || viewer.rank === "boss") return true;
  return viewer.rank === "moderator" && authorRank !== "admin" && authorRank !== "boss";
}

/** Borra lo vencido, filas y archivos. */
export async function purgeStories(db: Db, root: string, now = new Date()): Promise<void> {
  const gone = await db.delete(roomStories).where(lte(roomStories.expiresAt, now)).returning({ key: roomStories.storageKey });
  for (const { key } of gone) if (key) await removeStoredMedia(root, key);
}

export async function canPostStory(db: Db, user: SessionUser | null, roomId: string): Promise<boolean> {
  return Boolean(user && (await getChatConfig(db)).enabled && (await rankIn(db, user, roomId)));
}

async function readUpload(file: File): Promise<{ bytes: Uint8Array; mime: string }> {
  if (file.size > MAX_STORY_BYTES) throw new DomainError("image_too_big", "La imagen supera el máximo de 1,8 MB.");
  if (file.type === "image/gif") {
    const bytes = new Uint8Array(await file.arrayBuffer());
    const check = validateGifBytes(bytes);
    if (!check.ok) throw new DomainError("bad_image", check.message);
    return { bytes, mime: "image/gif" };
  }
  const check = await validateImageUpload(file);
  if (!check.ok) throw new DomainError("bad_image", check.message);
  return { bytes: check.bytes, mime: check.mime };
}

export async function addStory(db: Db, user: SessionUser, roomId: string, input: { file?: File; text?: string }, root: string, now = new Date()): Promise<{ id: string }> {
  await readable(db, roomId, user.id);
  const rank = await rankIn(db, user, roomId);
  if (!rank) throw new ForbiddenError("chat:story");
  if (!(await getChatConfig(db)).enabled) throw new DomainError("chat_off", "El chat está en pausa.");
  await assertNotMuted(db, clientOf(user.id), now, roomId);

  const text = (input.text ?? "").replace(/\s+/g, " ").trim();
  if (!text && !input.file) throw new DomainError("bad_story", "Escribe algo o elige una imagen.");
  if (text.length > MAX_STORY_TEXT) throw new DomainError("bad_story", `El texto admite ${MAX_STORY_TEXT} letras.`);
  if (LINK.test(text)) throw new DomainError("bad_story", "No se permiten enlaces en las historias.");
  const upload = input.file ? await readUpload(input.file) : null;

  await purgeStories(db, root, now);
  const [{ active }] = await db.select({ active: count() }).from(roomStories).where(and(eq(roomStories.conversationId, roomId), eq(roomStories.authorId, user.id), gt(roomStories.expiresAt, now)));
  if (active >= MAX_ACTIVE_STORIES) throw new DomainError("story_limit", `Puedes tener ${MAX_ACTIVE_STORIES} historias activas en esta sala.`);

  const storageKey = upload ? randomUUID() : null;
  if (upload) await storeBytesAtomically(root, storageKey!, upload.bytes);
  const [row] = await db
    .insert(roomStories)
    .values({ conversationId: roomId, authorId: user.id, authorRole: rank, storageKey, mime: upload?.mime ?? null, text: text || null, createdAt: now, expiresAt: new Date(now.getTime() + LIFE_MS) })
    .returning({ id: roomStories.id });
  return row;
}

/**
 * Historias vigentes de una sala. Las de quien ya no tiene rango (o fue expulsado) y las de personas bloqueadas
 * no salen. La respuesta no lleva ids de cuenta.
 */
export async function listStories(db: Db, roomId: string, viewerId: string | null, root: string, now = new Date()): Promise<Story[]> {
  await readable(db, roomId, viewerId);
  await purgeStories(db, root, now);
  if (!(await getChatConfig(db)).enabled) return [];
  const rows = await db.select().from(roomStories).where(and(eq(roomStories.conversationId, roomId), gt(roomStories.expiresAt, now))).orderBy(asc(roomStories.createdAt));
  const blocked = new Set(viewerId ? await blockedIds(db, viewerId) : []);
  const viewerUser = viewerId ? await userOf(db, viewerId) : undefined;
  const viewer = viewerUser ? { id: viewerUser.id, rank: await rankIn(db, viewerUser, roomId) } : null;

  const authors = new Map<string, { nickname: string; rank: Rank; group: number } | null>();
  const out: Story[] = [];
  for (const row of rows) {
    if (blocked.has(row.authorId)) continue;
    if (!authors.has(row.authorId)) {
      const u = await userOf(db, row.authorId);
      const rank = u ? await rankIn(db, u, roomId) : null;
      authors.set(row.authorId, u && rank ? { nickname: u.displayName ?? u.name, rank, group: authors.size } : null);
    }
    const author = authors.get(row.authorId);
    if (!author) continue;
    out.push({
      id: row.id,
      group: author.group,
      nickname: author.nickname,
      role: author.rank,
      text: row.text,
      imageUrl: row.storageKey ? `/api/rooms/stories/${row.id}/image` : null,
      at: row.createdAt.toISOString(),
      mine: row.authorId === viewerId,
      canDelete: mayDelete(viewer, row.authorId, author.rank),
    });
  }
  return out;
}

const UUID = /^[0-9a-f-]{36}$/i;
async function storyById(db: Db, id: string) {
  if (!UUID.test(id)) return undefined;
  const [row] = await db.select().from(roomStories).where(eq(roomStories.id, id));
  return row;
}

export async function removeStory(db: Db, user: SessionUser, id: string, root: string): Promise<void> {
  const row = await storyById(db, id);
  if (!row) throw new DomainError("not_found", "Esa historia ya no existe.");
  const author = await userOf(db, row.authorId);
  const viewer = { id: user.id, rank: await rankIn(db, user, row.conversationId) };
  // Cuenta también el rango con el que se publicó: perderlo no la deja al alcance de un moderador.
  const authorRank = (author && (await rankIn(db, author, row.conversationId))) ?? (row.authorRole as Rank);
  if (!mayDelete(viewer, row.authorId, authorRank)) throw new ForbiddenError("chat:story");
  await db.delete(roomStories).where(eq(roomStories.id, id));
  if (row.storageKey) await removeStoredMedia(root, row.storageKey);
  if (row.authorId !== user.id) await recordAudit(db, { userId: user.id, action: "chat.story_remove", entity: "chat", entityId: id });
}

/** La imagen, solo para quien puede ver la historia en la lista; si no, nulo. */
export async function readStoryImage(db: Db, id: string, viewerId: string | null, root: string, now = new Date()): Promise<{ bytes: Buffer; mime: string } | null> {
  const row = await storyById(db, id);
  if (!row?.storageKey || !row.mime || row.expiresAt <= now) return null;
  if (!(await openRoom(db, row.conversationId, { signedIn: viewerId !== null }))) return null;
  if (!(await getChatConfig(db)).enabled) return null;
  if (viewerId && (await blockedIds(db, viewerId)).includes(row.authorId)) return null;
  const author = await userOf(db, row.authorId);
  if (!author || !(await rankIn(db, author, row.conversationId))) return null;
  const bytes = await readStoredMedia(root, row.storageKey);
  return bytes ? { bytes, mime: row.mime } : null;
}
