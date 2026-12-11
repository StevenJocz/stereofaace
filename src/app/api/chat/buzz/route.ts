import { connection } from "next/server";
import { getCurrentUser } from "@/lib/auth/session";
import { getDb } from "@/lib/db";
import { chatBuzzHandler } from "@/modules/chat/http";

const ipOf = (r: Request) => r.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || r.headers.get("x-real-ip") || "local";

/** Zumbido a otra persona de la sala. */
export async function POST(request: Request) {
  await connection();
  return chatBuzzHandler(await getDb(), await getCurrentUser(), request, ipOf(request));
}
