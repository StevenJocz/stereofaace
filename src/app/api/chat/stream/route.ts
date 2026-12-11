import { connection } from "next/server";
import { getCurrentUser } from "@/lib/auth/session";
import { getDb } from "@/lib/db";
import { chatStream } from "@/modules/chat/stream";

const ipOf = (r: Request) => r.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || r.headers.get("x-real-ip") || "local";

/** Chat en tiempo real (SSE). Al reconectar, el navegador envía `Last-Event-ID`. */
export async function GET(request: Request) {
  await connection();
  const params = new URL(request.url).searchParams;
  const raw = request.headers.get("last-event-id") ?? params.get("after");
  const after = raw !== null && /^\d{1,15}$/.test(raw) ? Number(raw) : undefined;
  return chatStream(await getDb(), { after, user: await getCurrentUser(), ip: ipOf(request), signal: request.signal, room: params.get("room") });
}
