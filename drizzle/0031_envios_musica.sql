CREATE TABLE "music_submissions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"email" text NOT NULL,
	"artist_name" text NOT NULL,
	"members" text,
	"song_title" text NOT NULL,
	"song_description" text NOT NULL,
	"bio" text NOT NULL,
	"links" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"photo_key" text NOT NULL,
	"photo_mime" text NOT NULL,
	"song_key" text NOT NULL,
	"song_bytes" integer NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"reject_reason" text,
	"reviewed_by" uuid,
	"reviewed_at" timestamp with time zone,
	"artist_id" uuid,
	"az_path" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "music_submissions" ADD CONSTRAINT "music_submissions_reviewed_by_users_id_fk" FOREIGN KEY ("reviewed_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "music_submissions" ADD CONSTRAINT "music_submissions_artist_id_artists_id_fk" FOREIGN KEY ("artist_id") REFERENCES "public"."artists"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "music_submissions_status_idx" ON "music_submissions" USING btree ("status","created_at");