import { index, integer, jsonb, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { pk, timestamps } from "@/lib/db/columns";
import { artists, type ArtistLinks } from "@/modules/artists/schema";
import { users } from "@/modules/users/schema";

export const SUBMISSION_STATUSES = ["pending", "processing", "accepted", "rejected"] as const;
export type SubmissionStatus = (typeof SUBMISSION_STATUSES)[number];

/** Canciones que envían artistas emergentes. Los archivos quedan en privado hasta que alguien decide. */
export const musicSubmissions = pgTable(
  "music_submissions",
  {
    id: pk(),
    /** Solo para responder: nunca se publica. */
    email: text("email").notNull(),
    artistName: text("artist_name").notNull(),
    members: text("members"),
    songTitle: text("song_title").notNull(),
    songDescription: text("song_description").notNull(),
    bio: text("bio").notNull(),
    links: jsonb("links").$type<ArtistLinks>().notNull().default({}),
    /** Claves de los archivos en MEDIA_ROOT/submissions; se borran al decidir. */
    photoKey: text("photo_key").notNull(),
    photoMime: text("photo_mime").notNull(),
    songKey: text("song_key").notNull(),
    songBytes: integer("song_bytes").notNull(),
    status: text("status").$type<SubmissionStatus>().notNull().default("pending"),
    rejectReason: text("reject_reason"),
    reviewedBy: uuid("reviewed_by").references(() => users.id, { onDelete: "set null" }),
    reviewedAt: timestamp("reviewed_at", { withTimezone: true }),
    artistId: uuid("artist_id").references(() => artists.id, { onDelete: "set null" }),
    /** Ruta de la canción en la biblioteca de AzuraCast, al aceptarla. */
    azPath: text("az_path"),
    ...timestamps,
  },
  (t) => [index("music_submissions_status_idx").on(t.status, t.createdAt)],
);
