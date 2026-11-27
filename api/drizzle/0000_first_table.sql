CREATE TYPE "public"."exchange_status" AS ENUM('setup', 'drawn', 'ended');--> statement-breakpoint
CREATE TABLE "exchanges" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"budget_minor" integer NOT NULL,
	"currency" char(3) NOT NULL,
	"party_at" timestamp with time zone NOT NULL,
	"draw_at" timestamp with time zone,
	"status" "exchange_status" DEFAULT 'setup' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
