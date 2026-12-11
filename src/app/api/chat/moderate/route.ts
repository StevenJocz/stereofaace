import { connection } from "next/server";
import { getCurrentUser } from "@/lib/auth/session";
import { getDb } from "@/lib/db";
import { chatModerateHandler } from "@/modules/chat/http";

async function handle(request: Request) {
  await connection();
  return chatModerateHandler(await getDb(), await getCurrentUser(), request);
}

/** Moderación desde el propio chat: GET = sancionados; POST = acciones. */
export const GET = handle;
export const POST = handle;
