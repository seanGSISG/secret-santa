CREATE TYPE "public"."idea_kind" AS ENUM('link', 'text');--> statement-breakpoint
CREATE TABLE "ideas" (
	"id" uuid PRIMARY KEY NOT NULL,
	"exchange_id" uuid NOT NULL,
	"owner_member_id" uuid NOT NULL,
	"kind" "idea_kind" NOT NULL,
	"url" text,
	"title" text NOT NULL,
	"image_url" text,
	"price_text" text,
	"note" text DEFAULT '' NOT NULL,
	"rank" integer NOT NULL,
	"top_pick" boolean DEFAULT false NOT NULL,
	"bought_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	-- DEFERRABLE INITIALLY DEFERRED is written by hand (drizzle-kit cannot express it):
	-- the one statement that ranks the ideas again moves rows through each other's ranks,
	-- and the check runs at the end of the statement. A duplicate still fails.
	CONSTRAINT "ideas_owner_rank_unique" UNIQUE("owner_member_id","rank") DEFERRABLE INITIALLY DEFERRED,
	CONSTRAINT "ideas_kind_has_url" CHECK (("ideas"."kind" = 'link' and "ideas"."url" is not null) or ("ideas"."kind" = 'text' and "ideas"."url" is null)),
	CONSTRAINT "ideas_title_length" CHECK (char_length("ideas"."title") between 1 and 120),
	CONSTRAINT "ideas_note_length" CHECK (char_length("ideas"."note") <= 200)
);
--> statement-breakpoint
ALTER TABLE "ideas" ADD CONSTRAINT "ideas_exchange_id_exchanges_id_fk" FOREIGN KEY ("exchange_id") REFERENCES "public"."exchanges"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ideas" ADD CONSTRAINT "ideas_owner_member_id_memberships_id_fk" FOREIGN KEY ("owner_member_id") REFERENCES "public"."memberships"("id") ON DELETE cascade ON UPDATE no action;
