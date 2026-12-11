import { and, desc, eq, inArray, isNull, lte } from "drizzle-orm";
import type { Db } from "@/lib/db";
import { removeStoredMedia } from "@/modules/media/storage";
import { mediaIdOf } from "./attachments";
import { chatMedia, messages } from "./schema";

/** Cada sala guarda solo sus últimos mensajes; los más antiguos se borran de la base y del disco para que no crezca sin límite. */
export const KEEP_MESSAGES = 100;

/**
 * Borra los mensajes de una sala que quedan más allá de los últimos 100, junto con sus reportes (en cascada) y sus archivos
 * (imágenes, notas de voz, dibujos). No toca anuncios ni pedidos de canciones, que tienen su propio ciclo.
 */
export async function pruneRoomMessages(db: Db, roomId: string, root: string, keep: number = KEEP_MESSAGES): Promise<number> {
  const mine = and(eq(messages.conversationId, roomId), eq(messages.kind, "message"));
  const [edge] = await db.select({ seq: messages.seq }).from(messages).where(and(mine, isNull(messages.deletedAt))).orderBy(desc(messages.seq)).offset(keep).limit(1);
  if (!edge) return 0;
  const old = await db.select({ id: messages.id, attachment: messages.attachment }).from(messages).where(and(mine, lte(messages.seq, edge.seq)));
  if (old.length === 0) return 0;
  const mediaIds = old.map((m) => mediaIdOf(m.attachment)).filter((id): id is string => id !== null);
  await db.transaction(async (tx) => {
    await tx.delete(messages).where(inArray(messages.id, old.map((m) => m.id)));
    if (mediaIds.length) await tx.delete(chatMedia).where(inArray(chatMedia.id, mediaIds));
  });
  await Promise.all(mediaIds.map((id) => removeStoredMedia(root, id).catch(() => undefined)));
  return old.length;
}
