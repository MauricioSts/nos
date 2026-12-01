CREATE TABLE "memory_views" (
	"memory_id" uuid NOT NULL,
	"side" char(1) NOT NULL,
	"seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "memory_views_memory_id_side_pk" PRIMARY KEY("memory_id","side"),
	CONSTRAINT "memory_views_side_check" CHECK ("side" in ('a', 'b'))
);
--> statement-breakpoint
CREATE TABLE "push_subscriptions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"endpoint" text NOT NULL,
	"p256dh" text NOT NULL,
	"auth" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "push_subscriptions_endpoint_unique" UNIQUE("endpoint")
);
--> statement-breakpoint
ALTER TABLE "memory_views" ADD CONSTRAINT "memory_views_memory_id_memories_id_fk" FOREIGN KEY ("memory_id") REFERENCES "public"."memories"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "push_subscriptions" ADD CONSTRAINT "push_subscriptions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "push_subscriptions_user_id_idx" ON "push_subscriptions" USING btree ("user_id");--> statement-breakpoint
-- o que já existia antes do selo "novo" conta como visto pelos dois lados
INSERT INTO "memory_views" ("memory_id", "side") SELECT "id", 'a' FROM "memories" UNION ALL SELECT "id", 'b' FROM "memories";
