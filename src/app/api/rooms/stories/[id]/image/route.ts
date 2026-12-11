import { connection } from "next/server";
import { getCurrentUser } from "@/lib/auth/session";
import { getDb } from "@/lib/db";
import { readStoryImage } from "@/modules/chat/stories";
import { MEDIA_ROOT } from "@/modules/media/service";

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  await connection();
  const { id } = await params;
  const user = await getCurrentUser();
  const img = await readStoryImage(await getDb(), id, user?.id ?? null, MEDIA_ROOT);
  if (!img) return new Response(null, { status: 404 });
  return new Response(new Uint8Array(img.bytes), {
    headers: {
      "content-type": img.mime,
      // Sin caché: al borrarse, vencer o bloquear, deja de servirse.
      "cache-control": "private, no-store",
      "x-content-type-options": "nosniff",
      "content-security-policy": "default-src 'none'; sandbox",
    },
  });
}
