CREATE TABLE "room_stories" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"conversation_id" uuid NOT NULL,
	"author_id" uuid NOT NULL,
	"author_role" text NOT NULL,
	"storage_key" uuid,
	"mime" text,
	"text" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
ALTER TABLE "space_profiles" ALTER COLUMN "privacy" SET DEFAULT '{"listed":true,"showLocation":true,"showJoined":true,"showLinks":true,"showFavorites":true,"showFollows":true,"showOnline":true}'::jsonb;--> statement-breakpoint
ALTER TABLE "room_stories" ADD CONSTRAINT "room_stories_conversation_id_conversations_id_fk" FOREIGN KEY ("conversation_id") REFERENCES "public"."conversations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "room_stories" ADD CONSTRAINT "room_stories_author_id_users_id_fk" FOREIGN KEY ("author_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "room_stories_room_idx" ON "room_stories" USING btree ("conversation_id","expires_at");