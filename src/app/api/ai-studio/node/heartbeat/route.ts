import { connection } from "next/server";
import { getDb } from "@/lib/db";
import * as h from "@/modules/aistudio/handlers";

export async function POST(request: Request) {
  await connection();
  return h.nodeHeartbeatHandler(await getDb(), request);
}
