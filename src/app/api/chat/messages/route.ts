import { connection } from "next/server";
import { getCurrentUser } from "@/lib/auth/session";
import { getDb } from "@/lib/db";
import { currentGuest } from "@/modules/chat/guest-session";
import { publicChatGet, publicChatPost } from "@/modules/chat/http";

const ipOf = (r: Request) => r.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || r.headers.get("x-real-ip") || "local";

/** Chat público de la radio: mensajes nuevos desde un cursor. */
export async function GET(request: Request) {
  await connection();
  const p = new URL(request.url).searchParams;
  const db = await getDb();
  const user = await getCurrentUser();
  return publicChatGet(db, { after: p.get("after"), before: p.get("before"), room: p.get("room"), user, guest: await currentGuest(db, user !== null) });
}

export async function POST(request: Request) {
  await connection();
  const body: unknown = await request.json().catch(() => null);
  const db = await getDb();
  const user = await getCurrentUser();
  return publicChatPost(db, body, ipOf(request), user, await currentGuest(db, user !== null));
}
