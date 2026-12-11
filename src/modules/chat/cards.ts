import { and, asc, eq } from "drizzle-orm";
import type { Db } from "@/lib/db";
import { isFollowing } from "@/modules/spaces/follows";
import { assetUrl } from "@/modules/spaces/profile";
import { spaceAssets, spaceGenreOptions, spaceProfileGenres, spaceProfiles } from "@/modules/spaces/schema";
import { users } from "@/modules/users/schema";
import { resolveTarget, type Target } from "./targets";

export type ProfileCard = { nickname: string; username: string | null; avatarUrl: string | null; verified: boolean; genres: string[]; following: boolean };

/** Ficha corta de una persona. Sin Space publicado solo se ve el nombre. */
export async function profileCard(db: Db, viewerId: string | null, target: Target): Promise<ProfileCard> {
  const { userId, nickname } = await resolveTarget(db, viewerId, target);
  const [row] = await db
    .select({ name: users.name, username: spaceProfiles.username, displayName: spaceProfiles.displayName, status: spaceProfiles.status, badge: spaceProfiles.badgeVerifiedAt, avatarKey: spaceAssets.storageKey })
    .from(users)
    .leftJoin(spaceProfiles, eq(spaceProfiles.userId, users.id))
    .leftJoin(spaceAssets, and(eq(spaceAssets.id, spaceProfiles.avatarAssetId), eq(spaceAssets.status, "ok")))
    .where(eq(users.id, userId));
  const published = row.status === "published";
  const genres = published
    ? await db.select({ name: spaceGenreOptions.name }).from(spaceProfileGenres).innerJoin(spaceGenreOptions, eq(spaceGenreOptions.id, spaceProfileGenres.genreId)).where(eq(spaceProfileGenres.userId, userId)).orderBy(asc(spaceProfileGenres.position))
    : [];
  return {
    nickname: nickname ?? row.displayName ?? row.name,
    username: published ? row.username : null,
    avatarUrl: published && row.avatarKey ? assetUrl(row.avatarKey) : null,
    verified: published && Boolean(row.badge),
    genres: genres.map((g) => g.name),
    following: published && viewerId !== null && viewerId !== userId ? await isFollowing(db, viewerId, userId) : false,
  };
}
