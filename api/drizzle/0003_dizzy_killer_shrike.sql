CREATE TYPE "public"."membership_role" AS ENUM('organizer', 'participant');--> statement-breakpoint
CREATE TABLE "exclusions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"exchange_id" uuid NOT NULL,
	"member_a_id" uuid NOT NULL,
	"member_b_id" uuid NOT NULL,
	CONSTRAINT "exclusions_pair_unique" UNIQUE("exchange_id","member_a_id","member_b_id"),
	CONSTRAINT "exclusions_ordered" CHECK ("exclusions"."member_a_id" < "exclusions"."member_b_id")
);
--> statement-breakpoint
CREATE TABLE "memberships" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"exchange_id" uuid NOT NULL,
	"email" text NOT NULL,
	"user_id" text,
	"role" "membership_role" NOT NULL,
	"accepted_at" timestamp with time zone,
	"invite_token_hash" text,
	"invite_expires_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "memberships_exchange_email_unique" UNIQUE("exchange_id","email"),
	CONSTRAINT "memberships_invite_columns" CHECK (("memberships"."invite_token_hash" is null and "memberships"."invite_expires_at" is null) or ("memberships"."invite_token_hash" is not null and "memberships"."invite_expires_at" is not null))
);
--> statement-breakpoint
ALTER TABLE "exchanges" ADD COLUMN "organizer_id" text NOT NULL;--> statement-breakpoint
ALTER TABLE "exclusions" ADD CONSTRAINT "exclusions_exchange_id_exchanges_id_fk" FOREIGN KEY ("exchange_id") REFERENCES "public"."exchanges"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "exclusions" ADD CONSTRAINT "exclusions_member_a_id_memberships_id_fk" FOREIGN KEY ("member_a_id") REFERENCES "public"."memberships"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "exclusions" ADD CONSTRAINT "exclusions_member_b_id_memberships_id_fk" FOREIGN KEY ("member_b_id") REFERENCES "public"."memberships"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "memberships" ADD CONSTRAINT "memberships_exchange_id_exchanges_id_fk" FOREIGN KEY ("exchange_id") REFERENCES "public"."exchanges"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "memberships" ADD CONSTRAINT "memberships_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "exchanges" ADD CONSTRAINT "exchanges_organizer_id_user_id_fk" FOREIGN KEY ("organizer_id") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;