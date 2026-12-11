import { connection } from "next/server";
import { getCurrentUser } from "@/lib/auth/session";
import { getDb } from "@/lib/db";
import { reportsHandler } from "@/modules/chat/rooms-http";

async function handle(request: Request) {
  await connection();
  return reportsHandler(await getDb(), await getCurrentUser(), request);
}

export const GET = handle;
export const POST = handle;
