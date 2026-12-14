import { connection } from "next/server";
import { getCurrentUser } from "@/lib/auth/session";
import { getDb } from "@/lib/db";
import { can } from "@/lib/rbac";
import { submissionFile } from "@/modules/submissions/review";

/** Canción y foto de un envío sin decidir: solo con sesión y permiso. Admite `Range` para poder adelantar el audio. */
export async function GET(request: Request, { params }: { params: Promise<{ id: string; kind: string }> }) {
  await connection();
  const user = await getCurrentUser();
  if (!user || !can(user.role, "submission:read")) return new Response("No autorizado", { status: user ? 403 : 401 });
  const { id, kind } = await params;
  if (kind !== "song" && kind !== "photo") return new Response("No encontrado", { status: 404 });
  const file = await submissionFile(await getDb(), user, id, kind);
  if (!file) return new Response("No encontrado", { status: 404 });

  const total = file.bytes.length;
  const headers: Record<string, string> = { "content-type": file.mime, "cache-control": "private, no-store", "accept-ranges": "bytes" };
  const range = /^bytes=(\d+)-(\d*)$/.exec(request.headers.get("range") ?? "");
  const start = range ? Number(range[1]) : 0;
  const end = range?.[2] ? Math.min(Number(range[2]), total - 1) : total - 1;
  if (range && (start > end || start >= total)) return new Response(null, { status: 416, headers: { "content-range": `bytes */${total}` } });
  if (range) headers["content-range"] = `bytes ${start}-${end}/${total}`;
  headers["content-length"] = String(end - start + 1);
  return new Response(new Uint8Array(file.bytes.subarray(start, end + 1)), { status: range ? 206 : 200, headers });
}
