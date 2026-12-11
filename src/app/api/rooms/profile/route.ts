import { connection } from "next/server";
import { getCurrentUser } from "@/lib/auth/session";
import { getDb } from "@/lib/db";
import { profileHandler } from "@/modules/chat/rooms-http";

async function handle(request: Request) {
  await connection();
  return profileHandler(await getDb(), await getCurrentUser(), request);
}

export const GET = handle;
