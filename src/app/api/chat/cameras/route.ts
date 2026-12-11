import { connection } from "next/server";
import { getCurrentUser } from "@/lib/auth/session";
import { getDb } from "@/lib/db";
import { chatCamerasHandler } from "@/modules/chat/http";

const ipOf = (r: Request) => r.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || r.headers.get("x-real-ip") || "local";

export const GET = handle;
export const POST = handle;

/** Solicitudes de cámara: pedir, aceptar, rechazar y terminar. */
async function handle(request: Request) {
  await connection();
  return chatCamerasHandler(await getDb(), await getCurrentUser(), request, ipOf(request));
}
