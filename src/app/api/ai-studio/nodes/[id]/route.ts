import { connection } from "next/server";
import { getCurrentUser } from "@/lib/auth/session";
import { getDb } from "@/lib/db";
import * as h from "@/modules/aistudio/handlers";

export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  await connection();
  const { id } = await params;
  return h.nodeRevokeHandler(await getDb(), await getCurrentUser(), request, id);
}
