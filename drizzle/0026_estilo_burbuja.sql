CREATE TABLE "chat_styles" (
	"user_id" uuid PRIMARY KEY NOT NULL,
	"text_color" text NOT NULL,
	"bubble_color" text NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "messages" ADD COLUMN "style" text;--> statement-breakpoint
ALTER TABLE "chat_styles" ADD CONSTRAINT "chat_styles_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;