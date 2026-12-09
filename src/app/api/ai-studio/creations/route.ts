import { connection } from "next/server";
import { getCurrentUser } from "@/lib/auth/session";
import { getDb } from "@/lib/db";
import * as h from "@/modules/aistudio/handlers";
import { AI_STUDIO_ROOT } from "@/modules/aistudio/config";
export async function POST(request: Request) {
  await connection();
  return h.creationCreateHandler(await getDb(), await getCurrentUser(), request, AI_STUDIO_ROOT);
}
