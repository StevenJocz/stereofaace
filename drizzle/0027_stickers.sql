CREATE TABLE "chat_sticker_favs" (
	"user_id" uuid NOT NULL,
	"sticker_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "chat_sticker_favs_user_id_sticker_id_pk" PRIMARY KEY("user_id","sticker_id")
);
--> statement-breakpoint
CREATE TABLE "chat_stickers" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"owner_id" uuid NOT NULL,
	"name" text DEFAULT '' NOT NULL,
	"mime" text NOT NULL,
	"bytes" integer NOT NULL,
	"width" integer NOT NULL,
	"height" integer NOT NULL,
	"animated" boolean DEFAULT false NOT NULL,
	"status" text DEFAULT 'ok' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "chat_sticker_favs" ADD CONSTRAINT "chat_sticker_favs_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chat_sticker_favs" ADD CONSTRAINT "chat_sticker_favs_sticker_id_chat_stickers_id_fk" FOREIGN KEY ("sticker_id") REFERENCES "public"."chat_stickers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chat_stickers" ADD CONSTRAINT "chat_stickers_owner_id_users_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "chat_stickers_owner_idx" ON "chat_stickers" USING btree ("owner_id");--> statement-breakpoint
CREATE INDEX "chat_stickers_recent_idx" ON "chat_stickers" USING btree ("status","created_at");