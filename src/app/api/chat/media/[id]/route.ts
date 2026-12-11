import { connection } from "next/server";
import { getCurrentUser } from "@/lib/auth/session";
import { getDb } from "@/lib/db";
import { chatMediaGetHandler } from "@/modules/chat/http";
import { MEDIA_ROOT } from "@/modules/media/service";

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  await connection();
  const { id } = await params;
  return chatMediaGetHandler(await getDb(), await getCurrentUser(), id, MEDIA_ROOT);
}
