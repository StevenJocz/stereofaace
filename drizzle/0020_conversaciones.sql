CREATE TABLE "conversations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"slug" text,
	"kind" text DEFAULT 'room' NOT NULL,
	"title" text NOT NULL,
	"speakers_only" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "conversations_slug_unique" UNIQUE("slug")
);
--> statement-breakpoint
CREATE TABLE "messages" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"seq" bigserial NOT NULL,
	"conversation_id" uuid NOT NULL,
	"author_id" uuid,
	"client_id" text NOT NULL,
	"nickname" text NOT NULL,
	"verified" boolean DEFAULT false NOT NULL,
	"author_role" text,
	"kind" text DEFAULT 'message' NOT NULL,
	"body" text,
	"artist" text,
	"note" text,
	"gif" text,
	"deleted_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "messages_seq_unique" UNIQUE("seq")
);
--> statement-breakpoint
ALTER TABLE "messages" ADD CONSTRAINT "messages_conversation_id_conversations_id_fk" FOREIGN KEY ("conversation_id") REFERENCES "public"."conversations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "messages" ADD CONSTRAINT "messages_author_id_users_id_fk" FOREIGN KEY ("author_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "messages_conversation_seq_idx" ON "messages" USING btree ("conversation_id","seq");--> statement-breakpoint
-- Sala General y copia de los mensajes anteriores. chat_messages se conserva sin cambios.
INSERT INTO "conversations" ("id", "slug", "kind", "title")
VALUES ('00000000-0000-4000-8000-000000000001', 'general', 'room', 'General')
ON CONFLICT DO NOTHING;--> statement-breakpoint
INSERT INTO "messages" ("id", "seq", "conversation_id", "author_id", "client_id", "nickname", "verified", "author_role", "kind", "body", "artist", "note", "gif", "deleted_at", "created_at")
SELECT m."id", m."seq", '00000000-0000-4000-8000-000000000001', u."id", m."client_id", m."nickname", m."verified", m."author_role", m."kind", m."body", m."artist", m."note", m."gif", m."deleted_at", m."created_at"
FROM "chat_messages" m
LEFT JOIN "users" u ON 'u' || replace(u."id"::text, '-', '') = m."client_id"
ON CONFLICT DO NOTHING;--> statement-breakpoint
SELECT setval(pg_get_serial_sequence('messages', 'seq'), COALESCE((SELECT max("seq") FROM "messages"), 1), (SELECT count(*) > 0 FROM "messages"));
