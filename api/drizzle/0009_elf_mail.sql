-- The unique pair comes first: the foreign key of the notes names it.
ALTER TABLE "assignments" ADD CONSTRAINT "assignments_pair" UNIQUE("draw_id","santa_member_id","recipient_member_id");--> statement-breakpoint
CREATE TYPE "public"."note_kind" AS ENUM('note', 'clue');--> statement-breakpoint
CREATE TABLE "notes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"draw_id" uuid NOT NULL,
	"santa_member_id" uuid NOT NULL,
	"recipient_member_id" uuid NOT NULL,
	"from_santa" boolean NOT NULL,
	"kind" "note_kind" DEFAULT 'note' NOT NULL,
	"body" text NOT NULL,
	"guess_member_id" uuid,
	"read_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "notes_body_length" CHECK (char_length("notes"."body") between 1 and 500),
	CONSTRAINT "notes_clue_from_santa" CHECK ("notes"."kind" = 'note' or "notes"."from_santa"),
	CONSTRAINT "notes_guess_on_clue" CHECK ("notes"."guess_member_id" is null or "notes"."kind" = 'clue')
);
--> statement-breakpoint
ALTER TABLE "notes" ADD CONSTRAINT "notes_guess_member_id_memberships_id_fk" FOREIGN KEY ("guess_member_id") REFERENCES "public"."memberships"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notes" ADD CONSTRAINT "notes_pair_fk" FOREIGN KEY ("draw_id","santa_member_id","recipient_member_id") REFERENCES "public"."assignments"("draw_id","santa_member_id","recipient_member_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "notes_pair_idx" ON "notes" USING btree ("draw_id","santa_member_id","recipient_member_id","created_at");
