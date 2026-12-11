import { connection } from "next/server";
import { getCurrentUser } from "@/lib/auth/session";
import { getDb } from "@/lib/db";
import { chatStyleHandler } from "@/modules/chat/http";

const ipOf = (r: Request) => r.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || r.headers.get("x-real-ip") || "local";

/** Colores de letra y de burbuja de quien escribe. */
export async function POST(request: Request) {
  await connection();
  const body: unknown = await request.json().catch(() => null);
  return chatStyleHandler(await getDb(), request, body, await getCurrentUser(), ipOf(request));
}
