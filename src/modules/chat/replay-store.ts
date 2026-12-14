import { eq } from "drizzle-orm";
import type { Db } from "@/lib/db";
import { siteSettings } from "@/modules/settings/schema";
import type { Replay, ReplayTurn } from "@/ui/chat/replay";

async function load(db: Db) {
  const [row] = await db.select({ value: siteSettings.value }).from(siteSettings).where(eq(siteSettings.key, "chat.replay"));
  return row?.value as { version: string; rooms: Record<string, ReplayTurn[]> } | undefined;
}

/** Cuántos participantes de muestra tiene cada sala, para los contadores. */
export async function replayCounts(db: Db): Promise<Map<string, number>> {
  const rooms = (await load(db))?.rooms ?? {};
  return new Map(Object.entries(rooms).map(([id, turns]) => [id, new Set(turns.map((t) => t.nickname)).size]));
}

/** La conversación de muestra de una sala (la escribe `scripts/demo-chat/sembrar.mjs repetir`), si hay. */
export async function replayFor(db: Db, roomId: string): Promise<Replay | null> {
  const saved = await load(db);
  const turns = saved?.rooms[roomId];
  return turns?.length ? { version: saved!.version, turns } : null;
}
