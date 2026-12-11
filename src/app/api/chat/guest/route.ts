import { connection } from "next/server";
import { getDb } from "@/lib/db";
import { chatGuestHandler } from "@/modules/chat/http";

const ipOf = (r: Request) => r.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || r.headers.get("x-real-ip") || "local";

/** Entrar al chat como invitado con un nombre libre. */
export async function POST(request: Request) {
  await connection();
  const body: unknown = await request.json().catch(() => null);
  return chatGuestHandler(await getDb(), request, body, ipOf(request));
}
