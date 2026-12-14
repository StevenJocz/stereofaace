import { connection } from "next/server";
import { getDb } from "@/lib/db";
import { submitHandler } from "@/modules/submissions/http";

export async function POST(request: Request) {
  await connection();
  return submitHandler(await getDb(), request);
}
