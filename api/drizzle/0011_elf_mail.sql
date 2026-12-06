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
);--> statement-breakpoint
ALTER TABLE "exchanges" ADD COLUMN "mail_restarted_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "memberships" ADD COLUMN "mail_seen_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "notes" ADD CONSTRAINT "notes_pair_fk" FOREIGN KEY ("draw_id","santa_member_id","recipient_member_id") REFERENCES "public"."assignments"("draw_id","santa_member_id","recipient_member_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "notes_pair_idx" ON "notes" USING btree ("draw_id","santa_member_id","recipient_member_id","created_at");--> statement-breakpoint
-- Elf Mail starts fresh for everyone when the current draw changes: a new draw, or a change
-- after the draw (the revision goes up). One trigger, so it happens in the statement of the
-- change, whatever code makes it: every note of the exchange goes, guesses included, and the
-- exchange records the moment for the notice. The first draw (no draw before) is no restart.
-- Drizzle cannot express a trigger, so this part is written by hand.
CREATE OR REPLACE FUNCTION exchanges_restart_elf_mail() RETURNS trigger AS $$
BEGIN
  IF OLD.current_draw_id IS NOT NULL THEN
    DELETE FROM notes n USING draws d WHERE d.id = n.draw_id AND d.exchange_id = NEW.id;
    NEW.mail_restarted_at := now();
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;--> statement-breakpoint
CREATE TRIGGER exchanges_restart_elf_mail
  BEFORE UPDATE OF current_draw_id, draw_revision ON exchanges
  FOR EACH ROW
  WHEN (OLD.current_draw_id IS DISTINCT FROM NEW.current_draw_id
    OR OLD.draw_revision IS DISTINCT FROM NEW.draw_revision)
  EXECUTE FUNCTION exchanges_restart_elf_mail();
