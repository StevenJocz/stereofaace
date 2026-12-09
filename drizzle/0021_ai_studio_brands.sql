CREATE TABLE "ai_brands" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"slogan" text DEFAULT '' NOT NULL,
	"guide" text DEFAULT '' NOT NULL,
	"voice_id" uuid,
	"language" text DEFAULT 'es-CO' NOT NULL,
	"style_prompt" text DEFAULT '' NOT NULL,
	"speed" real DEFAULT 1 NOT NULL,
	"target_lufs" real DEFAULT -16 NOT NULL,
	"sample_text" text DEFAULT '' NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "ai_brands" ADD CONSTRAINT "ai_brands_voice_id_ai_voices_id_fk" FOREIGN KEY ("voice_id") REFERENCES "public"."ai_voices"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_brands" ADD CONSTRAINT "ai_brands_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "ai_brands_name_uq" ON "ai_brands" USING btree ("name");