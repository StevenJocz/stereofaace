CREATE TABLE "chat_ip_mutes" (
	"ip_hash" text PRIMARY KEY NOT NULL,
	"until" timestamp with time zone NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "messages" ADD COLUMN "ip_hash" text;--> statement-breakpoint
ALTER TABLE "chat_ip_mutes" ADD CONSTRAINT "chat_ip_mutes_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;