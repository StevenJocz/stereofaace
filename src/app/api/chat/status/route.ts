import { connection } from "next/server";
import { getCurrentUser } from "@/lib/auth/session";
import { getDb } from "@/lib/db";
import { chatStatusHandler } from "@/modules/chat/http";

const ipOf = (r: Request) => r.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || r.headers.get("x-real-ip") || "local";

/** Estado de presencia propio: en línea, ocupado, ausente. */
export async function POST(request: Request) {
  await connection();
  return chatStatusHandler(await getDb(), await getCurrentUser(), request, ipOf(request));
}
