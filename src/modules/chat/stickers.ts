import { randomUUID } from "node:crypto";
import { and, desc, eq } from "drizzle-orm";
import type { Db } from "@/lib/db";
import { DomainError } from "@/lib/errors";
import { assertCan, type Actor } from "@/lib/rbac";
import { readStoredMedia, removeStoredMedia, storeBytesAtomically } from "@/modules/media/storage";
import { recordAudit } from "@/modules/users/audit";
import { chatStickerFavs, chatStickers } from "./schema";

/** Stickers: PNG, GIF o WebP (también animados). Se validan por su contenido, nunca por el nombre ni el tipo declarado. */
export const MAX_STICKER_BYTES = 512 * 1024;
export const MAX_STICKER_SIDE = 512;
export const MAX_USER_STICKERS = 40;

export type StickerCheck = { ok: true; mime: string; width: number; height: number; animated: boolean } | { ok: false; message: string };

const ascii = (b: Uint8Array, from: number, to: number) => String.fromCharCode(...b.slice(from, to));
const be32 = (b: Uint8Array, i: number) => ((b[i] << 24) | (b[i + 1] << 16) | (b[i + 2] << 8) | b[i + 3]) >>> 0;
const le16 = (b: Uint8Array, i: number) => b[i] | (b[i + 1] << 8);
const le24 = (b: Uint8Array, i: number) => b[i] | (b[i + 1] << 8) | (b[i + 2] << 16);

export function validateStickerBytes(b: Uint8Array): StickerCheck {
  if (b.byteLength > MAX_STICKER_BYTES) return { ok: false, message: "El sticker supera el máximo de 512 KB." };
  let mime: string | null = null;
  let width = 0;
  let height = 0;
  let animated = false;
  if (b.byteLength >= 24 && b[0] === 0x89 && ascii(b, 1, 4) === "PNG" && ascii(b, 12, 16) === "IHDR") {
    mime = "image/png";
    width = be32(b, 16);
    height = be32(b, 20);
  } else if (b.byteLength >= 10 && (ascii(b, 0, 6) === "GIF87a" || ascii(b, 0, 6) === "GIF89a")) {
    if (b[b.byteLength - 1] !== 0x3b) return { ok: false, message: "El GIF está incompleto o dañado." };
    mime = "image/gif";
    width = le16(b, 6);
    height = le16(b, 8);
    animated = true;
  } else if (b.byteLength >= 30 && ascii(b, 0, 4) === "RIFF" && ascii(b, 8, 12) === "WEBP") {
    mime = "image/webp";
    const kind = ascii(b, 12, 16);
    if (kind === "VP8X") {
      width = le24(b, 24) + 1;
      height = le24(b, 27) + 1;
      animated = (b[20] & 0x02) !== 0;
    } else if (kind === "VP8L" && b[20] === 0x2f) {
      const bits = (b[21] | (b[22] << 8) | (b[23] << 16) | (b[24] << 24)) >>> 0;
      width = (bits & 0x3fff) + 1;
      height = ((bits >>> 14) & 0x3fff) + 1;
    } else if (kind === "VP8 " && b[23] === 0x9d && b[24] === 0x01 && b[25] === 0x2a) {
      width = le16(b, 26) & 0x3fff;
      height = le16(b, 28) & 0x3fff;
    }
  }
  if (!mime) return { ok: false, message: "Ese archivo no es un sticker válido. Usa PNG, GIF o WebP." };
  if (width < 1 || height < 1) return { ok: false, message: "El sticker no es válido." };
  if (width > MAX_STICKER_SIDE || height > MAX_STICKER_SIDE) return { ok: false, message: `El sticker es muy grande: máximo ${MAX_STICKER_SIDE}×${MAX_STICKER_SIDE} px.` };
  return { ok: true, mime, width, height, animated };
}

export type Sticker = { id: string; url: string; name: string; animated: boolean; mine: boolean; favorite: boolean };
type Row = typeof chatStickers.$inferSelect;
const toSticker = (r: Row, viewerId: string, favs: Set<string>): Sticker => ({ id: r.id, url: `/api/chat/stickers/${r.id}`, name: r.name, animated: r.animated, mine: r.ownerId === viewerId, favorite: favs.has(r.id) });
const ID = /^[0-9a-f-]{36}$/i;

export async function uploadSticker(db: Db, userId: string, root: string, file: File, name = ""): Promise<Sticker> {
  if (file.size > MAX_STICKER_BYTES) throw new DomainError("media_too_big", "El sticker supera el máximo de 512 KB.");
  const bytes = new Uint8Array(await file.arrayBuffer());
  const check = validateStickerBytes(bytes);
  if (!check.ok) throw new DomainError("bad_media", check.message);
  const mine = await db.select({ id: chatStickers.id }).from(chatStickers).where(eq(chatStickers.ownerId, userId));
  if (mine.length >= MAX_USER_STICKERS) throw new DomainError("gallery_full", `Puedes subir hasta ${MAX_USER_STICKERS} stickers. Borra alguno para subir otro.`);
  const id = randomUUID();
  await storeBytesAtomically(root, id, bytes);
  try {
    const [row] = await db.insert(chatStickers).values({ id, ownerId: userId, name: name.trim().slice(0, 40), mime: check.mime, bytes: bytes.byteLength, width: check.width, height: check.height, animated: check.animated }).returning();
    await db.insert(chatStickerFavs).values({ userId, stickerId: id }).onConflictDoNothing(); // lo que subes queda en tus favoritos
    return toSticker(row, userId, new Set([id]));
  } catch (e) {
    await removeStoredMedia(root, id).catch(() => undefined);
    throw e;
  }
}

/** Los stickers favoritos de esa persona (los que subió y los que guardó de otras). No hay banco público: se descubren en el chat. */
export async function listStickers(db: Db, viewerId: string): Promise<{ favorites: Sticker[] }> {
  const rows = await db
    .select({ s: chatStickers, at: chatStickerFavs.createdAt })
    .from(chatStickerFavs)
    .innerJoin(chatStickers, eq(chatStickers.id, chatStickerFavs.stickerId))
    .where(and(eq(chatStickerFavs.userId, viewerId), eq(chatStickers.status, "ok")))
    .orderBy(desc(chatStickerFavs.createdAt));
  return { favorites: rows.map((r) => toSticker(r.s, viewerId, new Set([r.s.id]))) };
}

export async function setFavorite(db: Db, userId: string, stickerId: string, favorite: boolean): Promise<void> {
  if (!favorite) {
    if (ID.test(stickerId)) await db.delete(chatStickerFavs).where(and(eq(chatStickerFavs.userId, userId), eq(chatStickerFavs.stickerId, stickerId)));
    return;
  }
  if (!(await stickerUsable(db, stickerId))) throw new DomainError("not_found", "Ese sticker ya no está disponible.");
  await db.insert(chatStickerFavs).values({ userId, stickerId }).onConflictDoNothing();
}

/** ¿Existe y no lo retiró el equipo? Cualquiera con cuenta puede enviarlo. */
export async function stickerUsable(db: Db, id: string): Promise<boolean> {
  if (!ID.test(id)) return false;
  const [r] = await db.select({ id: chatStickers.id }).from(chatStickers).where(and(eq(chatStickers.id, id), eq(chatStickers.status, "ok")));
  return Boolean(r);
}

export async function removeSticker(db: Db, userId: string, root: string, id: string): Promise<void> {
  if (!ID.test(id)) throw new DomainError("not_found", "Ese sticker no existe.");
  const [r] = await db.delete(chatStickers).where(and(eq(chatStickers.id, id), eq(chatStickers.ownerId, userId))).returning({ id: chatStickers.id });
  if (!r) throw new DomainError("not_found", "Ese sticker no existe.");
  await removeStoredMedia(root, id).catch(() => undefined);
}

/** Moderación (locutores y superiores): retira un sticker de la comunidad. */
export async function flagSticker(db: Db, actor: Actor | null, id: string): Promise<void> {
  assertCan(actor, "studio:update");
  if (!ID.test(id)) throw new DomainError("not_found", "Ese sticker no existe.");
  const [r] = await db.update(chatStickers).set({ status: "flagged" }).where(eq(chatStickers.id, id)).returning({ id: chatStickers.id });
  if (!r) throw new DomainError("not_found", "Ese sticker no existe.");
  await recordAudit(db, { userId: actor!.id, action: "chat.sticker.remove", entity: "chat_sticker", entityId: id });
}

export async function readSticker(db: Db, id: string, root: string): Promise<{ bytes: Buffer; mime: string } | null> {
  if (!ID.test(id)) return null;
  const [r] = await db.select({ mime: chatStickers.mime }).from(chatStickers).where(and(eq(chatStickers.id, id), eq(chatStickers.status, "ok")));
  if (!r) return null;
  const bytes = await readStoredMedia(root, id);
  return bytes ? { bytes, mime: r.mime } : null;
}
