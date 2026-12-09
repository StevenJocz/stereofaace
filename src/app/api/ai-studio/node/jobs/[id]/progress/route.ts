import { connection } from "next/server";
import { getDb } from "@/lib/db";
import * as h from "@/modules/aistudio/handlers";

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  await connection();
  const { id } = await params;
  return h.nodeProgressHandler(await getDb(), request, id);
}
