import { randomUUID } from "node:crypto";
import { inArray, sql } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "@/lib/db";
import { DomainError } from "@/lib/errors";
import { removeStoredMedia, storeBytesAtomically } from "@/modules/media/storage";
import { validateImageUpload } from "@/modules/media/validation";
import { validateAudioUpload } from "@/modules/studio/audio-validation";
import { submissionsRoot } from "./files";
import { musicSubmissions } from "./schema";
import { LINK_KEYS, PHOTO_MAX_BYTES, SONG_MAX_BYTES, submissionInputSchema } from "./validators";

export const SUBMISSION_PENDING_MAX = 100;

const fileError = (field: "song" | "photo", message: string) => new z.ZodError([{ code: "custom", path: [field], message, input: undefined }]);

/** Valida y guarda un envío. `raw` son los campos del formulario tal como llegan (`link_instagram`, etc.). */
export async function createSubmission(
  db: Db,
  raw: Record<string, unknown>,
  files: { song: File | null; photo: File | null },
  mediaRoot?: string,
): Promise<{ id: string }> {
  const links = Object.fromEntries(LINK_KEYS.map((k) => [k, typeof raw[`link_${k}`] === "string" ? String(raw[`link_${k}`]).trim() : ""]).filter(([, v]) => v));
  const input = submissionInputSchema.parse({ ...raw, links });

  if (!files.song || files.song.size === 0) throw fileError("song", "Adjunta la canción en MP3");
  if (!files.photo || files.photo.size === 0) throw fileError("photo", "Adjunta una foto de la banda o artista");
  if (files.photo.size > PHOTO_MAX_BYTES) throw fileError("photo", "La foto supera el máximo de 5 MB");
  const song = await validateAudioUpload(files.song, SONG_MAX_BYTES);
  if (!song.ok) throw fileError("song", song.message);
  if (song.mime !== "audio/mpeg") throw fileError("song", "La canción debe estar en MP3");
  const photo = await validateImageUpload(files.photo);
  if (!photo.ok) throw fileError("photo", photo.message);

  const [{ c }] = await db
    .select({ c: sql<number>`count(*)` })
    .from(musicSubmissions)
    .where(inArray(musicSubmissions.status, ["pending", "processing"]));
  if (Number(c) >= SUBMISSION_PENDING_MAX)
    throw new DomainError("submissions_full", "Tenemos demasiados envíos pendientes de escuchar. Inténtalo en unos días.");

  const root = submissionsRoot(mediaRoot);
  const songKey = randomUUID();
  const photoKey = randomUUID();
  try {
    await storeBytesAtomically(root, songKey, song.bytes);
    await storeBytesAtomically(root, photoKey, photo.bytes);
    const [row] = await db
      .insert(musicSubmissions)
      .values({
        email: input.email,
        artistName: input.artistName,
        members: input.members || null,
        songTitle: input.songTitle,
        songDescription: input.songDescription,
        bio: input.bio,
        links: input.links,
        photoKey,
        photoMime: photo.mime,
        songKey,
        songBytes: song.bytes.length,
      })
      .returning({ id: musicSubmissions.id });
    return row;
  } catch (error) {
    await Promise.all([removeStoredMedia(root, songKey), removeStoredMedia(root, photoKey)]).catch(() => undefined);
    throw error;
  }
}
