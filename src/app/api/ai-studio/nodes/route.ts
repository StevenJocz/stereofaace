import { connection } from "next/server";
import { getCurrentUser } from "@/lib/auth/session";
import { getDb } from "@/lib/db";
import * as h from "@/modules/aistudio/handlers";

export async function POST(request: Request) {
  await connection();
  return h.nodeCreateHandler(await getDb(), await getCurrentUser(), request);
}
