import { ZodError } from "zod";
import type { Db } from "@/lib/db";
import { sameOrigin } from "@/lib/csrf";
import { DomainError } from "@/lib/errors";
import { rateLimit } from "@/lib/rate-limit";
import { ForbiddenError } from "@/lib/rbac";
import type { SessionUser } from "@/modules/users/auth";
import { block, listBlocked, unblock } from "./blocks";
import { profileCard } from "./cards";
import { lobbyData } from "./lobby";
import { closeMessageReport, listMessageReports, reportMessage } from "./reports";
import type { Target } from "./targets";

/* Rutas de las salas: fichas, bloqueos y reportes. */

const NO_STORE = { "cache-control": "no-store" };
export const json = (data: unknown, status = 200) => Response.json(data, { status, headers: NO_STORE });

export async function guard(work: () => Promise<Response>): Promise<Response> {
  try {
    return await work();
  } catch (error) {
    if (error instanceof ForbiddenError) return json({ error: "No tienes permiso." }, 403);
    if (error instanceof ZodError) return json({ error: error.issues[0]?.message ?? "Datos no válidos." }, 400);
    if (error instanceof DomainError) return json({ error: error.message, code: error.code }, error.code === "auth_required" ? 401 : error.code === "not_found" ? 404 : 400);
    console.error("[salas]", error);
    return json({ error: "No se pudo completar la petición." }, 500);
  }
}

/** Comprueba sesión, origen y ritmo de una acción que cambia algo; devuelve la respuesta de rechazo o nulo. */
export function refuse(user: SessionUser | null, request: Request, bucket: string, max: number, windowMs: number): Response | null {
  if (!user) return json({ error: "Entra a tu cuenta para hacer esto.", code: "auth_required" }, 401);
  if (!sameOrigin(request)) return json({ error: "Origen no permitido." }, 403);
  if (!rateLimit(`${bucket}:${user.id}`, max, windowMs).ok) return json({ error: "Vas muy rápido. Espera un momento." }, 429);
  return null;
}

export const readBody = async (request: Request): Promise<Record<string, unknown>> => {
  const b: unknown = await request.json().catch(() => null);
  return b && typeof b === "object" && !Array.isArray(b) ? (b as Record<string, unknown>) : {};
};

function targetOf(message: unknown, username: unknown): Target {
  if (typeof username === "string" && username) return { username };
  const seq = Number(message);
  if (Number.isInteger(seq) && seq > 0) return { message: seq };
  throw new DomainError("bad_target", "Falta decir de quién se trata.");
}

export function lobbyHandler(db: Db, user: SessionUser | null): Promise<Response> {
  return guard(async () => json(await lobbyData(db, user?.id ?? null)));
}

export function profileHandler(db: Db, user: SessionUser | null, request: Request): Promise<Response> {
  return guard(async () => {
    const p = new URL(request.url).searchParams;
    return json({ card: await profileCard(db, user?.id ?? null, targetOf(p.get("message"), p.get("username"))) });
  });
}

/** GET: a quién bloqueé. POST: bloquear. DELETE ?id=: desbloquear. */
export function blocksHandler(db: Db, user: SessionUser | null, request: Request): Promise<Response> {
  return guard(async () => {
    if (request.method === "GET") return user ? json({ blocked: await listBlocked(db, user.id) }) : json({ blocked: [] }, 401);
    const no = refuse(user, request, "rooms:block", 20, 60_000);
    if (no) return no;
    if (request.method === "DELETE") await unblock(db, user!.id, Number(new URL(request.url).searchParams.get("id")) || 0);
    else {
      const b = await readBody(request);
      await block(db, user!.id, targetOf(b.message, b.username));
    }
    return json({ ok: true });
  });
}

/** GET: reportes abiertos (para el equipo). POST: reportar un mensaje, o cerrar un reporte con {close: id}. */
export function reportsHandler(db: Db, user: SessionUser | null, request: Request): Promise<Response> {
  return guard(async () => {
    if (request.method === "GET") return json({ reports: await listMessageReports(db, user) });
    const b = user && sameOrigin(request) ? await readBody(request) : {};
    const closing = typeof b.close === "string";
    const no = refuse(user, request, closing ? "rooms:report-close" : "rooms:report", closing ? 60 : 10, closing ? 60_000 : 3600_000);
    if (no) return no;
    if (closing) {
      if (!/^[0-9a-f-]{36}$/i.test(b.close as string)) return json({ error: "Reporte no válido." }, 400);
      await closeMessageReport(db, user, b.close as string);
    } else await reportMessage(db, user!.id, b);
    return json({ ok: true });
  });
}
