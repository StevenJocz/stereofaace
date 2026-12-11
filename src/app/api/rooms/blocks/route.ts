import { connection } from "next/server";
import { getCurrentUser } from "@/lib/auth/session";
import { getDb } from "@/lib/db";
import { blocksHandler } from "@/modules/chat/rooms-http";

async function handle(request: Request) {
  await connection();
  return blocksHandler(await getDb(), await getCurrentUser(), request);
}

export const GET = handle;
export const POST = handle;
export const DELETE = handle;
