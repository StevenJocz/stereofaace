import { connection } from "next/server";
import { getDb } from "@/lib/db";
import * as h from "@/modules/aistudio/handlers";
import { AI_STUDIO_ROOT } from "@/modules/aistudio/config";
export async function PUT(request: Request, { params }: { params: Promise<{ id: string }> }) {
  await connection();
  const { id } = await params;
  return h.nodeAssetPutHandler(await getDb(), request, id, AI_STUDIO_ROOT);
}
