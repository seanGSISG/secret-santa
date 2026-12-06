-- A rule can be one way: the Santa `member_a_id` must not draw `member_b_id`, who may still draw
-- them. Every existing row, and every row that the previous release writes, is two-way
-- (`one_way` false, the smaller id first), so that release works on this schema.
ALTER TABLE "exclusions" ADD COLUMN "one_way" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "exclusions" ADD CONSTRAINT "exclusions_not_self" CHECK ("exclusions"."member_a_id" <> "exclusions"."member_b_id");--> statement-breakpoint
ALTER TABLE "exclusions" DROP CONSTRAINT "exclusions_ordered";--> statement-breakpoint
ALTER TABLE "exclusions" ADD CONSTRAINT "exclusions_ordered" CHECK ("exclusions"."one_way" or "exclusions"."member_a_id" < "exclusions"."member_b_id");--> statement-breakpoint

-- Written by hand (Drizzle cannot express a trigger): the check function of the trigger
-- `assignments_exclusion_pair` reads the direction. A two-way rule forbids the pair in both
-- directions, as before; a one-way rule forbids only its Santa giving to its person.
CREATE OR REPLACE FUNCTION assignments_refuse_exclusion_pair() RETURNS trigger AS $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM exclusions e
    JOIN draws d ON d.id = NEW.draw_id
    WHERE e.exchange_id = d.exchange_id
      AND (
        (NOT e.one_way
          AND e.member_a_id = LEAST(NEW.santa_member_id, NEW.recipient_member_id)
          AND e.member_b_id = GREATEST(NEW.santa_member_id, NEW.recipient_member_id))
        OR (e.one_way
          AND e.member_a_id = NEW.santa_member_id
          AND e.member_b_id = NEW.recipient_member_id)
      )
  ) THEN
    RAISE EXCEPTION 'The assignment is a pair that the exchange excludes';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
