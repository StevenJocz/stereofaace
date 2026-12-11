import { connection } from "next/server";
import { getCurrentUser } from "@/lib/auth/session";
import { getDb } from "@/lib/db";
import { storiesHandler } from "@/modules/chat/rooms-http";
import { MEDIA_ROOT } from "@/modules/media/service";

async function handle(request: Request) {
  await connection();
  return storiesHandler(await getDb(), await getCurrentUser(), request, MEDIA_ROOT);
}

export const GET = handle;
export const POST = handle;
export const DELETE = handle;
