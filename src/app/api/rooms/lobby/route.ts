import { connection } from "next/server";
import { getCurrentUser } from "@/lib/auth/session";
import { getDb } from "@/lib/db";
import { lobbyHandler } from "@/modules/chat/rooms-http";

export async function GET() {
  await connection();
  return lobbyHandler(await getDb(), await getCurrentUser());
}
