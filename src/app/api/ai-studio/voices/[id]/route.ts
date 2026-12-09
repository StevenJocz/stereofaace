import { connection } from "next/server";
import { getCurrentUser } from "@/lib/auth/session";
import { getDb } from "@/lib/db";
import * as h from "@/modules/aistudio/handlers";
import { AI_STUDIO_ROOT } from "@/modules/aistudio/config";
export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  await connection();
  const { id } = await params;
  return h.voicePatchHandler(await getDb(), await getCurrentUser(), request, id);
}

export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  await connection();
  const { id } = await params;
  return h.voiceDeleteHandler(await getDb(), await getCurrentUser(), request, id, AI_STUDIO_ROOT);
}
