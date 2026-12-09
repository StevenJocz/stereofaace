import { connection } from "next/server";
import { getCurrentUser } from "@/lib/auth/session";
import { getDb } from "@/lib/db";
import * as h from "@/modules/aistudio/handlers";
import { AI_STUDIO_ROOT } from "@/modules/aistudio/config";
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  await connection();
  const { id } = await params;
  return h.assetGetHandler(await getDb(), await getCurrentUser(), request, id, AI_STUDIO_ROOT);
}

export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  await connection();
  const { id } = await params;
  return h.assetDeleteHandler(await getDb(), await getCurrentUser(), request, id, AI_STUDIO_ROOT);
}
