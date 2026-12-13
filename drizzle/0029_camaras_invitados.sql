ALTER TABLE "chat_camera_requests" ALTER COLUMN "viewer_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "chat_camera_requests" ADD COLUMN "guest_id" uuid;--> statement-breakpoint
ALTER TABLE "chat_camera_requests" ADD CONSTRAINT "chat_camera_requests_guest_id_chat_guests_id_fk" FOREIGN KEY ("guest_id") REFERENCES "public"."chat_guests"("id") ON DELETE cascade ON UPDATE no action;