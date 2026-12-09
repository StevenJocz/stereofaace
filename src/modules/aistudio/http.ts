import { ZodError } from "zod";
import { sameOrigin } from "@/lib/csrf";
import type { Db } from "@/lib/db";
import { DomainError } from "@/lib/errors";
import { ForbiddenError, type Actor } from "@/lib/rbac";
import { AI_STUDIO_ROOT, MAX_ASSET_BYTES, MAX_REFERENCE_BYTES, isAiStudioEnabled } from "./config";
import { authenticateNode } from "./nodes";

export const reply = (status: number, error: string) => Response.json({ error }, { status, headers: { "cache-control": "no-store" } });
export const json = (data: unknown, status = 200) => Response.json(data, { status, headers: { "cache-control": "no-store" } });

const STATUS: Record<string, number> = {
  ai_disabled: 404,
  voice_not_found: 404,
  job_not_found: 404,
  node_not_found: 404,
  asset_not_found: 404,
  job_finished: 409,
  job_not_running: 409,
  job_cancelled: 409,
  queue_full: 429,
  voice_builtin: 409,
  brand_exists: 409,
  brand_not_found: 404,
  creation_too_big: 413,
  job_not_yours: 403,
  asset_forbidden: 403,
};

function translate(error: unknown): Response {
  if (error instanceof ForbiddenError) return reply(403, "No tienes permiso para usar AI Studio.");
  if (error instanceof ZodError) return reply(400, error.issues[0]?.message ?? "Datos no válidos.");
  if (error instanceof DomainError) return reply(STATUS[error.code] ?? 400, error.message);
  console.error("[ai-studio]", error);
  return reply(500, "No se pudo completar la petición.");
}

/**
 * Puerta del administrador: módulo activo, sesión, y en mutaciones el origen del propio sitio (CSRF).
 * El permiso fino (`aistudio:*`) lo vuelve a comprobar cada servicio: nunca solo la interfaz.
 */
export async function adminGuard(actor: Actor | null, request: Request | null, work: () => Promise<Response>): Promise<Response> {
  if (!isAiStudioEnabled()) return reply(404, "No encontrado.");
  if (!actor) return reply(401, "Inicia sesión.");
  if (request && request.method !== "GET" && request.method !== "HEAD" && !sameOrigin(request)) return reply(403, "Origen no permitido.");
  try {
    return await work();
  } catch (error) {
    return translate(error);
  }
}

/** Puerta del nodo: módulo activo y token válido (el 401 no revela si el módulo existe). */
export async function nodeGuard(db: Db, request: Request, work: (node: { id: string; name: string }) => Promise<Response>): Promise<Response> {
  const node = await authenticateNode(db, request.headers.get("authorization"));
  if (!node) return reply(401, "Token de nodo no válido.");
  try {
    return await work(node);
  } catch (error) {
    return translate(error);
  }
}

/**
 * Lee un cuerpo respetando un máximo: rechaza por el tamaño declarado antes de leer y, además, corta la lectura en
 * cuanto se supera (un cliente puede mentir en `Content-Length` o enviar el cuerpo por partes).
 */
export async function readBody(request: Request, maxBytes: number): Promise<Uint8Array | Response> {
  const declared = request.headers.get("content-length");
  if (declared !== null) {
    const n = Number(declared);
    if (!Number.isFinite(n) || n < 0) return reply(400, "Tamaño de contenido no válido.");
    if (n > maxBytes) return reply(413, "El contenido es demasiado grande.");
  }
  if (!request.body) return new Uint8Array(0);
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel().catch(() => undefined);
      return reply(413, "El contenido es demasiado grande.");
    }
    chunks.push(value);
  }
  const out = new Uint8Array(total);
  let at = 0;
  for (const c of chunks) {
    out.set(c, at);
    at += c.byteLength;
  }
  return out;
}

export { AI_STUDIO_ROOT, MAX_ASSET_BYTES, MAX_REFERENCE_BYTES };
