import { eq } from "drizzle-orm";
import type { Db } from "@/lib/db";
import { siteSettings } from "@/modules/settings/schema";
import type { Replay, ReplayTurn } from "@/ui/chat/replay";

/** La conversación de muestra de una sala (la escribe `scripts/demo-chat/sembrar.mjs repetir`), si hay. */
export async function replayFor(db: Db, roomId: string): Promise<Replay | null> {
  const [row] = await db.select({ value: siteSettings.value }).from(siteSettings).where(eq(siteSettings.key, "chat.replay"));
  const saved = row?.value as { version: string; rooms: Record<string, ReplayTurn[]> } | undefined;
  const turns = saved?.rooms[roomId];
  return turns?.length ? { version: saved!.version, turns } : null;
}
