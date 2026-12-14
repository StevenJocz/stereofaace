import { z } from "zod";
import { httpsUrlSchema } from "@/lib/validation";

export const SONG_MAX_BYTES = 20 * 1024 * 1024;
export const PHOTO_MAX_BYTES = 5 * 1024 * 1024;

export const LINK_KEYS = ["spotify", "soundcloud", "bandcamp", "youtube", "instagram", "x", "facebook", "tiktok", "web"] as const;

const text = (max: number, what: string) =>
  z.string({ error: `${what} es obligatorio` }).trim().min(1, `${what} es obligatorio`).max(max, `Máximo ${max} caracteres`);

export const submissionInputSchema = z.object({
  email: z.string().trim().max(200).pipe(z.email("Escribe un correo válido")),
  artistName: text(120, "El nombre de la banda o artista"),
  members: z.string().trim().max(200).optional(),
  songTitle: text(120, "El título de la canción"),
  songDescription: text(300, "La descripción de la canción"),
  bio: text(4000, "La biografía"),
  links: z.partialRecord(z.enum(LINK_KEYS), httpsUrlSchema).default({}),
  rights: z.literal("on", { error: "Debes aceptar la autorización para enviar" }),
});
export type SubmissionInput = z.input<typeof submissionInputSchema>;
