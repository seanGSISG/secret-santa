ALTER TABLE "assignments" ADD COLUMN "opened_at" timestamp with time zone;--> statement-breakpoint
-- Written by hand: a Santa who opened the box before this column has opened.
UPDATE "assignments" SET "opened_at" = "revealed_at" WHERE "revealed_at" IS NOT NULL;
