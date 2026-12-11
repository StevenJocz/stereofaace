import { connection } from "next/server";
import { getDb } from "@/lib/db";
import { stickerGetHandler } from "@/modules/chat/http";
import { MEDIA_ROOT } from "@/modules/media/service";

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  await connection();
  const { id } = await params;
  return stickerGetHandler(await getDb(), id, MEDIA_ROOT);
}
