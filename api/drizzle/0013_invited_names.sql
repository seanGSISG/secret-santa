ALTER TABLE "memberships" ADD COLUMN "display_name" text;--> statement-breakpoint
ALTER TABLE "memberships" ADD COLUMN "avatar_color" text;--> statement-breakpoint
ALTER TABLE "memberships" ADD CONSTRAINT "memberships_display_name_length" CHECK ("memberships"."display_name" is null or char_length("memberships"."display_name") between 1 and 40);--> statement-breakpoint
ALTER TABLE "memberships" ADD CONSTRAINT "memberships_avatar_color" CHECK ("memberships"."avatar_color" is null or "memberships"."avatar_color" in ('amber', 'pine', 'rose', 'sky', 'violet'));