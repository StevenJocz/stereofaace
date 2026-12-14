import { ZodError } from "zod";
import { sameOrigin } from "@/lib/csrf";
import type { Db } from "@/lib/db";
import { DomainError } from "@/lib/errors";
import { isRateLimited, rateLimit } from "@/lib/rate-limit";
import { fieldErrors } from "@/lib/validation";
import { createSubmission } from "./service";
import { PHOTO_MAX_BYTES, SONG_MAX_BYTES } from "./validators";

const MAX_BODY = SONG_MAX_BYTES + PHOTO_MAX_BYTES + 100_000;
const HOUR = 60 * 60 * 1000;

const reply = (status: number, error: string, fields?: Record<string, string[]>) => Response.json({ error, fields }, { status });

/** Recibe el formulario público. Origen, tamaño y límite se comprueban antes de leer el cuerpo. */
export async function submitHandler(db: Db, request: Request, mediaRoot?: string): Promise<Response> {
  if (!sameOrigin(request)) return reply(403, "Origen no permitido.");
  const declared = request.headers.get("content-length");
  if (declared === null) return reply(411, "Falta el tamaño del contenido.");
  if (!(Number(declared) >= 0) || Number(declared) > MAX_BODY) return reply(413, "Los archivos pesan demasiado.");
  const ip = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || request.headers.get("x-real-ip") || "local";
  if (!rateLimit(`submission:try:${ip}`, 15, HOUR).ok) return reply(429, "Demasiados intentos. Prueba de nuevo más tarde.");

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return reply(400, "Cuerpo no válido.");
  }
  // Campo trampa: las personas no lo ven; un robot lo rellena y cree que funcionó.
  if (form.get("website")) return Response.json({ ok: true }, { status: 201 });

  const sent = `submission:ok:${ip}`;
  const file = (k: string) => {
    const v = form.get(k);
    return v instanceof File ? v : null;
  };
  const raw = Object.fromEntries([...form].filter(([, v]) => typeof v === "string"));
  try {
    if (isRateLimited(sent, 3, HOUR)) return reply(429, "Ya enviaste varias canciones. Prueba de nuevo en una hora.");
    await createSubmission(db, raw, { song: file("song"), photo: file("photo") }, mediaRoot);
    rateLimit(sent, 3, HOUR);
    return Response.json({ ok: true }, { status: 201 });
  } catch (error) {
    if (error instanceof ZodError) return reply(400, "Revisa los campos marcados.", fieldErrors(error));
    if (error instanceof DomainError) return reply(409, error.message);
    console.error("[submissions]", error);
    return reply(500, "No pudimos recibir tu canción. Inténtalo de nuevo.");
  }
}
