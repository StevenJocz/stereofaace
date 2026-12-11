import { connection } from "next/server";
import { getCurrentUser } from "@/lib/auth/session";
import { getDb } from "@/lib/db";
import { currentGuest } from "@/modules/chat/guest-session";
import { chatStream } from "@/modules/chat/stream";

const ipOf = (r: Request) => r.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || r.headers.get("x-real-ip") || "local";

/** Chat en tiempo real (SSE). Al reconectar, el navegador envía `Last-Event-ID`. */
export async function GET(request: Request) {
  await connection();
  const params = new URL(request.url).searchParams;
  const raw = request.headers.get("last-event-id") ?? params.get("after");
  const after = raw !== null && /^\d{1,15}$/.test(raw) ? Number(raw) : undefined;
  const db = await getDb();
  const user = await getCurrentUser();
  return chatStream(db, { after, user, guest: await currentGuest(db, user !== null), ip: ipOf(request), signal: request.signal, room: params.get("room") });
}
