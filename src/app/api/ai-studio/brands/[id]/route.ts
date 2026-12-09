import { connection } from "next/server";
import { getCurrentUser } from "@/lib/auth/session";
import { getDb } from "@/lib/db";
import * as h from "@/modules/aistudio/handlers";
export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  await connection();
  const { id } = await params;
  return h.brandUpdateHandler(await getDb(), await getCurrentUser(), request, id);
}
export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  await connection();
  const { id } = await params;
  return h.brandDeleteHandler(await getDb(), await getCurrentUser(), request, id);
}
