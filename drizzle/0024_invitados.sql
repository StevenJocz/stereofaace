CREATE TABLE "chat_guests" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"token_hash" text NOT NULL,
	"nickname" text NOT NULL,
	"nickname_key" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "chat_guests_token_hash_unique" UNIQUE("token_hash"),
	CONSTRAINT "chat_guests_nickname_key_unique" UNIQUE("nickname_key")
);
--> statement-breakpoint
CREATE INDEX "chat_guests_seen_idx" ON "chat_guests" USING btree ("last_seen_at");