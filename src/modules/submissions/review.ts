import { randomUUID } from "node:crypto";
import { and, asc, desc, eq, inArray, isNotNull, isNull, lt, or, sql } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "@/lib/db";
import { uniqueSlug } from "@/lib/admin/slug";
import { DomainError } from "@/lib/errors";
import { assertCan, type Actor } from "@/lib/rbac";
import { SITE_URL } from "@/lib/site";
import { slugify } from "@/lib/slug";
import { artistGenres, artists } from "@/modules/artists/schema";
import { media } from "@/modules/media/schema";
import { MEDIA_ROOT } from "@/modules/media/service";
import { readStoredMedia, removeStoredMedia, storeImageAtomically } from "@/modules/media/storage";
import { radioPrograms } from "@/modules/schedule/schema";
import { djUsernameOf } from "@/modules/studio/dj-accounts";
import type { AzuraClient } from "@/modules/studio/azuracast";
import { systemAzuraClient } from "@/modules/studio/settings";
import { createMailer, type Mailer } from "@/modules/spaces/mailer";
import { genres } from "@/modules/taxonomy/schema";
import { recordAudit } from "@/modules/users/audit";
import { submissionsRoot } from "./files";
import { musicSubmissions, type SubmissionStatus } from "./schema";

export const EMERGING_PLAYLIST = "Emergentes";
/** Peso bajo: se mezcla con la rotación general sin dominarla. Se ajusta en la Biblioteca. */
const EMERGING_WEIGHT = 2;
/** Un envío que quedó «en proceso» (servidor reiniciado a medias) se puede retomar pasado este tiempo. */
const STALE_MS = 10 * 60 * 1000;

export type Submission = typeof musicSubmissions.$inferSelect;
export type ReviewDeps = { fetchImpl?: typeof fetch; mediaRoot?: string; mailer?: Mailer };
export type ReviewResult = { mailed: boolean; email: string };

export const acceptSchema = z.object({
  artistId: z.union([z.literal("new"), z.uuid()]),
  programId: z.uuid().optional(),
  genreIds: z.array(z.uuid()).max(8).default([]),
});

export async function listSubmissions(db: Db, actor: Actor | null, status: SubmissionStatus): Promise<Submission[]> {
  assertCan(actor, "submission:read");
  const which: SubmissionStatus[] = status === "pending" ? ["pending", "processing"] : [status];
  return db
    .select()
    .from(musicSubmissions)
    .where(inArray(musicSubmissions.status, which))
    .orderBy(status === "pending" ? asc(musicSubmissions.createdAt) : desc(musicSubmissions.reviewedAt))
    .limit(100);
}

export async function getSubmission(db: Db, actor: Actor | null, id: string): Promise<Submission | null> {
  assertCan(actor, "submission:read");
  if (!z.uuid().safeParse(id).success) return null;
  const [row] = await db.select().from(musicSubmissions).where(eq(musicSubmissions.id, id));
  return row ?? null;
}

/** Programas que se pueden elegir: con lista de música; un locutor, solo los suyos. */
async function selectablePrograms(db: Db, actor: Actor) {
  const rows = await db
    .select({ id: radioPrograms.id, name: radioPrograms.name, playlistId: radioPrograms.playlistId, djUsername: radioPrograms.djUsername })
    .from(radioPrograms)
    .where(and(isNull(radioPrograms.deletedAt), eq(radioPrograms.active, true), isNotNull(radioPrograms.playlistId)))
    .orderBy(asc(radioPrograms.name));
  if (actor.role !== "locutor") return rows;
  const dj = await djUsernameOf(db, actor);
  return rows.filter((p) => dj !== null && p.djUsername?.toLowerCase() === dj.toLowerCase());
}

export async function reviewOptions(db: Db, actor: Actor | null, artistName?: string) {
  assertCan(actor, "submission:review");
  const [programs, genreRows, matches] = await Promise.all([
    selectablePrograms(db, actor),
    db.select({ id: genres.id, name: genres.name }).from(genres).orderBy(asc(genres.name)),
    artistName
      ? db
          .select({ id: artists.id, name: artists.name, slug: artists.slug })
          .from(artists)
          .where(and(isNull(artists.deletedAt), sql`lower(${artists.name}) = lower(${artistName})`))
      : [],
  ]);
  return { programs: programs.map(({ id, name }) => ({ id, name })), genres: genreRows, matches };
}

export async function submissionFile(db: Db, actor: Actor | null, id: string, kind: "song" | "photo", mediaRoot?: string): Promise<{ bytes: Buffer; mime: string } | null> {
  const row = await getSubmission(db, actor, id);
  if (!row) return null;
  const bytes = await readStoredMedia(submissionsRoot(mediaRoot), kind === "song" ? row.songKey : row.photoKey);
  return bytes ? { bytes, mime: kind === "song" ? "audio/mpeg" : row.photoMime } : null;
}

/** Pasa a «processing» solo si sigue libre: así dos personas no deciden lo mismo. */
async function claim(db: Db, id: string): Promise<Submission> {
  const [row] = await db
    .update(musicSubmissions)
    .set({ status: "processing", updatedAt: new Date() })
    .where(
      and(
        eq(musicSubmissions.id, id),
        or(eq(musicSubmissions.status, "pending"), and(eq(musicSubmissions.status, "processing"), lt(musicSubmissions.updatedAt, new Date(Date.now() - STALE_MS)))),
      ),
    )
    .returning();
  if (!row) throw new DomainError("submission_taken", "Este envío ya se decidió o alguien lo está procesando.");
  return row;
}

const release = (db: Db, id: string) => db.update(musicSubmissions).set({ status: "pending" }).where(eq(musicSubmissions.id, id));

const removeFiles = (row: Submission, mediaRoot?: string) =>
  Promise.all([row.songKey, row.photoKey].map((k) => removeStoredMedia(submissionsRoot(mediaRoot), k))).catch((error) =>
    console.error("[submissions] no se pudieron borrar los archivos", error),
  );

/** Sin correo configurado (o si el proveedor falla) la decisión se mantiene y se informa que no se avisó. */
async function notify(mailer: Mailer, to: string, subject: string, body: string): Promise<boolean> {
  if (!mailer.configured) return false;
  try {
    await mailer.send({ to, subject, text: `${body}\n\nStereoFace · ${SITE_URL}` });
    return true;
  } catch (error) {
    console.error("[submissions] no se pudo enviar el correo", error instanceof Error ? error.message : error);
    return false;
  }
}

const fileSafe = (s: string) => s.replace(/[\\/<>:"|?*\u0000-\u001f.]/g, " ").replace(/\s+/g, " ").trim().slice(0, 60) || "sin nombre";

async function emergingPlaylist(client: AzuraClient): Promise<number> {
  const find = async () => (await client.listPlaylistsRaw()).find((p) => p.name === EMERGING_PLAYLIST)?.id;
  const found = await find();
  if (found !== undefined) return found;
  await client.createPlaylist({ name: EMERGING_PLAYLIST, type: "default", source: "songs", order: "shuffle", weight: EMERGING_WEIGHT, is_enabled: true, schedule_items: [] });
  const created = await find();
  if (created === undefined) throw new DomainError("azuracast_error", "AzuraCast no devolvió la lista creada.");
  return created;
}

export async function acceptSubmission(db: Db, actor: Actor | null, id: string, raw: unknown, deps: ReviewDeps = {}): Promise<ReviewResult> {
  assertCan(actor, "submission:review");
  const choice = acceptSchema.parse(raw);
  const mediaRoot = deps.mediaRoot ?? MEDIA_ROOT;

  let programPlaylist: number | null = null;
  if (choice.programId) {
    const program = (await selectablePrograms(db, actor)).find((p) => p.id === choice.programId);
    if (!program) throw new DomainError("program_not_found", "Ese programa no está disponible para ti.");
    programPlaylist = program.playlistId;
  }
  if (choice.artistId !== "new") {
    const [known] = await db.select({ id: artists.id }).from(artists).where(and(eq(artists.id, choice.artistId), isNull(artists.deletedAt)));
    if (!known) throw new DomainError("not_found", "Ese artista ya no existe.");
  }

  const row = await claim(db, id);
  let client: AzuraClient | null = null;
  let uploaded: string | null = null;
  let photoKey: string | null = null;
  try {
    const song = await readStoredMedia(submissionsRoot(mediaRoot), row.songKey);
    const photo = await readStoredMedia(submissionsRoot(mediaRoot), row.photoKey);
    if (!song || !photo) throw new DomainError("submission_files", "Los archivos de este envío ya no están en el servidor.");

    client = await systemAzuraClient(db, deps.fetchImpl);
    const path = `${EMERGING_PLAYLIST}/${fileSafe(row.artistName)} - ${fileSafe(row.songTitle)} ${randomUUID().slice(0, 8)}.mp3`;
    const emerging = await emergingPlaylist(client);
    await client.uploadFile(path, new Uint8Array(song));
    uploaded = path;
    await client.batch({ do: "playlist", files: [path], dirs: [], playlists: programPlaylist === null ? [emerging] : [emerging, programPlaylist] });
    await client.setFileTags(path, row.songTitle, row.artistName);

    let image: { storageKey: string; bytes: number } | null = null;
    if (choice.artistId === "new") {
      image = await storeImageAtomically(mediaRoot, new File([new Uint8Array(photo)], "foto", { type: row.photoMime }));
      photoKey = image.storageKey;
    }
    const sentOn = row.createdAt.toISOString().slice(0, 10);
    await db.transaction(async (tx) => {
      let artistId = choice.artistId;
      if (image) {
        const [picture] = await tx
          .insert(media)
          .values({
            storageKey: image.storageKey,
            mime: row.photoMime,
            bytes: image.bytes,
            alt: row.artistName,
            credit: row.artistName,
            license: `Autorizada por el artista en su envío del ${sentOn}`,
            uploadedBy: actor.id,
          })
          .returning({ id: media.id });
        const slug = await uniqueSlug(tx as unknown as Db, artists, slugify(row.artistName), "artista");
        const [artist] = await tx
          .insert(artists)
          .values({ slug, name: row.artistName, bio: row.bio, links: row.links, photoId: picture.id })
          .returning({ id: artists.id });
        artistId = artist.id;
        if (choice.genreIds.length) await tx.insert(artistGenres).values(choice.genreIds.map((genreId) => ({ artistId, genreId })));
      }
      await tx
        .update(musicSubmissions)
        .set({ status: "accepted", artistId, azPath: path, reviewedBy: actor.id, reviewedAt: new Date() })
        .where(eq(musicSubmissions.id, id));
    });
  } catch (error) {
    if (client && uploaded) await client.batch({ do: "delete", files: [uploaded], dirs: [] }).catch(() => undefined);
    if (photoKey) await removeStoredMedia(mediaRoot, photoKey).catch(() => undefined);
    await release(db, id);
    throw error;
  }

  await removeFiles(row, mediaRoot);
  await recordAudit(db, { userId: actor.id, action: "submission.accept", entity: "music_submission", entityId: id, diff: { programId: choice.programId ?? null } });
  const mailed = await notify(
    deps.mailer ?? createMailer(),
    row.email,
    `Tu canción «${row.songTitle}» va a sonar en StereoFace`,
    `Hola, ${row.artistName}.\n\nAceptamos «${row.songTitle}»: ya está en la rotación de StereoFace Radio.`,
  );
  return { mailed, email: row.email };
}

export async function rejectSubmission(db: Db, actor: Actor | null, id: string, reason: string, deps: ReviewDeps = {}): Promise<ReviewResult> {
  assertCan(actor, "submission:review");
  const why = z.string().trim().max(500, "Máximo 500 caracteres").parse(reason);
  const row = await claim(db, id);
  await db
    .update(musicSubmissions)
    .set({ status: "rejected", rejectReason: why || null, reviewedBy: actor.id, reviewedAt: new Date() })
    .where(eq(musicSubmissions.id, id));
  await removeFiles(row, deps.mediaRoot);
  await recordAudit(db, { userId: actor.id, action: "submission.reject", entity: "music_submission", entityId: id });
  const mailed = await notify(
    deps.mailer ?? createMailer(),
    row.email,
    `Sobre tu canción «${row.songTitle}»`,
    `Hola, ${row.artistName}.\n\nEscuchamos «${row.songTitle}» y por ahora no la vamos a programar.${why ? `\n\n${why}` : ""}\n\nGracias por compartirla.`,
  );
  return { mailed, email: row.email };
}
