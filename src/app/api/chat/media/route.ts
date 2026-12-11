import { connection } from "next/server";
import { getCurrentUser } from "@/lib/auth/session";
import { getDb } from "@/lib/db";
import { chatMediaPostHandler } from "@/modules/chat/http";
import { MEDIA_ROOT } from "@/modules/media/service";

const ipOf = (r: Request) => r.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || r.headers.get("x-real-ip") || "local";

/** Imagen, nota de voz o dibujo en un mensaje (multipart). */
export async function POST(request: Request) {
  await connection();
  return chatMediaPostHandler(await getDb(), await getCurrentUser(), request, ipOf(request), MEDIA_ROOT);
}
