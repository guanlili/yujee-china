CREATE TYPE "public"."ticket_template" AS ENUM('concert', 'polaroid');--> statement-breakpoint
CREATE TABLE "tickets" (
	"id" text PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"album_id" text NOT NULL,
	"user_id" text NOT NULL,
	"template" "ticket_template" NOT NULL,
	"title" text NOT NULL,
	"date" text NOT NULL,
	"location" text NOT NULL,
	"note" text NOT NULL,
	"image_r2_key" text NOT NULL,
	"serial" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "tickets" ADD CONSTRAINT "tickets_album_id_albums_id_fk" FOREIGN KEY ("album_id") REFERENCES "public"."albums"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tickets" ADD CONSTRAINT "tickets_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_tickets_album_created" ON "tickets" USING btree ("album_id","created_at");--> statement-breakpoint
CREATE INDEX "idx_tickets_user_created" ON "tickets" USING btree ("user_id","created_at");