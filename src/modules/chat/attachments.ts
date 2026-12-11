import { and, eq, isNull } from "drizzle-orm";
import type { Db } from "@/lib/db";
import { DomainError } from "@/lib/errors";
import { readStoredMedia } from "@/modules/media/storage";
import { validateImageUpload } from "@/modules/media/validation";
import { blockedIds } from "./blocks";
import { openRoom } from "./rooms";
import { chatMedia, messages } from "./schema";

/** Lo que admite Nginx hoy en una petición ronda los 2 MB. */
export const MAX_IMAGE_BYTES = 1_800_000;
export const MAX_VOICE_BYTES = 1_500_000;
export type MediaKind = "img" | "voice" | "draw";
export type PreparedMedia = { kind: MediaKind; bytes: Uint8Array; mime: string };

const YT_ID = /^[\w-]{11}$/;
const YT_HOSTS = new Set(["youtube.com", "www.youtube.com", "m.youtube.com", "music.youtube.com", "youtube-nocookie.com", "www.youtube-nocookie.com", "youtu.be"]);

/** Id de un video a partir de un enlace de YouTube (watch, youtu.be, shorts, embed); null si no lo es. */
export function parseYoutubeId(input: string): string | null {
  const raw = input.trim();
  if (!raw || raw.length > 300) return null;
  let url: URL;
  try {
    url = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`);
  } catch {
    return null;
  }
  if (!/^https?:$/.test(url.protocol) || !YT_HOSTS.has(url.hostname.toLowerCase())) return null;
  const parts = url.pathname.split("/").filter(Boolean);
  const id = url.hostname.toLowerCase() === "youtu.be" ? parts[0] : parts[0] === "watch" ? url.searchParams.get("v") : ["shorts", "embed", "live", "v"].includes(parts[0] ?? "") ? parts[1] : null;
  return id && YT_ID.test(id) ? id : null;
}

/** Tipo de audio por los primeros bytes (webm/ogg/mp4/mp3); null si no es audio conocido. */
export function sniffAudio(b: Uint8Array): string | null {
  const ascii = (from: number, to: number) => String.fromCharCode(...b.slice(from, to));
  if (b.length >= 4 && b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3) return "audio/webm";
  if (b.length >= 4 && ascii(0, 4) === "OggS") return "audio/ogg";
  if (b.length >= 12 && ascii(4, 8) === "ftyp") return "audio/mp4";
  return null;
}

/** Valida lo que se subió según su contenido y tamaño; el tipo que declara el navegador no cuenta. */
export async function prepareMedia(kind: MediaKind, file: File): Promise<PreparedMedia> {
  if (kind === "voice") {
    if (file.size > MAX_VOICE_BYTES) throw new DomainError("media_too_big", "La nota de voz supera el máximo de 1,5 MB.");
    const bytes = new Uint8Array(await file.arrayBuffer());
    const mime = sniffAudio(bytes);
    if (!mime) throw new DomainError("bad_media", "Esa nota de voz no es un audio válido.");
    return { kind, bytes, mime };
  }
  if (file.size > MAX_IMAGE_BYTES) throw new DomainError("media_too_big", "La imagen supera el máximo de 1,8 MB.");
  const check = await validateImageUpload(file);
  if (!check.ok) throw new DomainError("bad_media", check.message);
  return { kind, bytes: check.bytes, mime: check.mime };
}

const ATTACHMENT = /^(img|voice|draw):([0-9a-f-]{36})$/i;
export const mediaIdOf = (attachment: string | null): string | null => ATTACHMENT.exec(attachment ?? "")?.[2] ?? null;

/**
 * Archivo de un mensaje. Solo si el mensaje sigue ahí, quien mira puede ver la sala y no bloqueó a su autor.
 * Un id que no existe o un mensaje borrado dan lo mismo: nada.
 */
export async function readChatMedia(db: Db, id: string, viewerId: string | null, root: string): Promise<{ bytes: Buffer; mime: string } | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const [row] = await db.select().from(chatMedia).where(eq(chatMedia.id, id));
  if (!row) return null;
  const [msg] = await db
    .select({ authorId: messages.authorId })
    .from(messages)
    .where(and(eq(messages.conversationId, row.conversationId), eq(messages.attachment, `${row.kind}:${row.id}`), isNull(messages.deletedAt)));
  if (!msg) return null;
  if (!(await openRoom(db, row.conversationId, { signedIn: viewerId !== null }))) return null;
  if (viewerId && msg.authorId && (await blockedIds(db, viewerId)).includes(msg.authorId)) return null;
  const bytes = await readStoredMedia(root, row.id);
  return bytes ? { bytes, mime: row.mime } : null;
}
