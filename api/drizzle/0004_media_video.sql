ALTER TABLE "photos" ADD COLUMN "kind" text DEFAULT 'photo' NOT NULL;--> statement-breakpoint
ALTER TABLE "photos" ADD COLUMN "format" text DEFAULT 'webp' NOT NULL;--> statement-breakpoint
ALTER TABLE "photos" ADD COLUMN "status" text DEFAULT 'ready' NOT NULL;--> statement-breakpoint
ALTER TABLE "photos" ADD COLUMN "duration_ms" integer;--> statement-breakpoint
ALTER TABLE "photos" ADD CONSTRAINT "photos_kind_check" CHECK ("kind" in ('photo', 'video'));--> statement-breakpoint
ALTER TABLE "photos" ADD CONSTRAINT "photos_format_check" CHECK ("format" in ('webp', 'avif'));--> statement-breakpoint
ALTER TABLE "photos" ADD CONSTRAINT "photos_status_check" CHECK ("status" in ('processing', 'ready', 'failed'));