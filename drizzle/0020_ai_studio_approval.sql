ALTER TABLE "ai_assets" ADD COLUMN "category" text;--> statement-breakpoint
ALTER TABLE "ai_assets" ADD COLUMN "export_status" text;--> statement-breakpoint
ALTER TABLE "ai_assets" ADD COLUMN "export_path" text;--> statement-breakpoint
ALTER TABLE "ai_assets" ADD COLUMN "exported_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "ai_assets" ADD COLUMN "export_error" text;