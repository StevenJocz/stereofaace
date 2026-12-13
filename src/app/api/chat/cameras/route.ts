import { connection } from "next/server";
import { getCurrentUser } from "@/lib/auth/session";
import { getDb } from "@/lib/db";
import { currentGuest } from "@/modules/chat/guest-session";
import { chatCamerasHandler } from "@/modules/chat/http";

const ipOf = (r: Request) => r.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || r.headers.get("x-real-ip") || "local";

export const GET = handle;
export const POST = handle;

/** Solicitudes de cámara: pedir, aceptar, rechazar y terminar. */
async function handle(request: Request) {
  await connection();
  const db = await getDb();
  const user = await getCurrentUser();
  return chatCamerasHandler(db, user, request, ipOf(request), await currentGuest(db, user !== null));
}
