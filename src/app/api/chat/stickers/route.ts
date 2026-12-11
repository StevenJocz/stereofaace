import { connection } from "next/server";
import { getCurrentUser } from "@/lib/auth/session";
import { getDb } from "@/lib/db";
import { stickersHandler } from "@/modules/chat/http";
import { MEDIA_ROOT } from "@/modules/media/service";

export const GET = handle;
export const POST = handle;
export const DELETE = handle;

/** Banco de stickers: lista, subida, favoritos y borrado. */
async function handle(request: Request) {
  await connection();
  return stickersHandler(await getDb(), await getCurrentUser(), request, MEDIA_ROOT);
}
