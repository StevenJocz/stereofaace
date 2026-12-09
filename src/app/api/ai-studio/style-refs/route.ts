import { connection } from "next/server";
import { getCurrentUser } from "@/lib/auth/session";
import { getDb } from "@/lib/db";
import * as h from "@/modules/aistudio/handlers";
import { AI_STUDIO_ROOT } from "@/modules/aistudio/config";
export async function GET(request: Request) {
  await connection();
  return h.styleRefsListHandler(await getDb(), await getCurrentUser(), request);
}

export async function POST(request: Request) {
  await connection();
  return h.styleRefCreateHandler(await getDb(), await getCurrentUser(), request, AI_STUDIO_ROOT);
}
