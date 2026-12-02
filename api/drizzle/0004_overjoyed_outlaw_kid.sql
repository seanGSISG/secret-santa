CREATE TYPE "public"."gift_status" AS ENUM('idea', 'bought', 'wrapped');--> statement-breakpoint
CREATE TABLE "assignments" (
	"draw_id" uuid NOT NULL,
	"santa_member_id" uuid NOT NULL,
	"recipient_member_id" uuid NOT NULL,
	"revealed_at" timestamp with time zone,
	"gift_status" "gift_status" DEFAULT 'idea' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "assignments_draw_id_santa_member_id_pk" PRIMARY KEY("draw_id","santa_member_id"),
	CONSTRAINT "assignments_one_recipient" UNIQUE("draw_id","recipient_member_id"),
	CONSTRAINT "assignments_not_self" CHECK ("assignments"."santa_member_id" <> "assignments"."recipient_member_id")
);
--> statement-breakpoint
CREATE TABLE "draws" (
	"id" uuid PRIMARY KEY NOT NULL,
	"exchange_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "exchanges" ADD COLUMN "current_draw_id" uuid;--> statement-breakpoint
ALTER TABLE "assignments" ADD CONSTRAINT "assignments_draw_id_draws_id_fk" FOREIGN KEY ("draw_id") REFERENCES "public"."draws"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "assignments" ADD CONSTRAINT "assignments_santa_member_id_memberships_id_fk" FOREIGN KEY ("santa_member_id") REFERENCES "public"."memberships"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "assignments" ADD CONSTRAINT "assignments_recipient_member_id_memberships_id_fk" FOREIGN KEY ("recipient_member_id") REFERENCES "public"."memberships"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "draws" ADD CONSTRAINT "draws_exchange_id_exchanges_id_fk" FOREIGN KEY ("exchange_id") REFERENCES "public"."exchanges"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "exchanges" ADD CONSTRAINT "exchanges_current_draw_id_draws_id_fk" FOREIGN KEY ("current_draw_id") REFERENCES "public"."draws"("id") ON DELETE no action ON UPDATE no action;