import type { Db } from "@/lib/db";
import { countByRoom, followedOnline, type Person } from "./presence";
import { replayCounts } from "./replay-store";
import { listRooms, type Room } from "./rooms";
import { getChatConfig } from "./service";

export type Lobby = { rooms: (Room & { online: number })[]; following: Person[]; enabled: boolean; signedIn: boolean };

/** Lo que enseña el lobby: salas que esa persona puede ver, cuánta gente hay ahora y a quién sigue que esté dentro. */
export async function lobbyData(db: Db, viewerId: string | null): Promise<Lobby> {
  const [rooms, config] = await Promise.all([listRooms(db, { signedIn: viewerId !== null }), getChatConfig(db)]);
  const counts = countByRoom();
  const demo = config.enabled ? await replayCounts(db) : new Map<string, number>();
  return {
    rooms: rooms.map((r) => ({ ...r, online: (counts.get(r.id) ?? 0) + (demo.get(r.id) ?? 0) })),
    following: viewerId ? await followedOnline(db, viewerId) : [],
    enabled: config.enabled,
    signedIn: viewerId !== null,
  };
}
