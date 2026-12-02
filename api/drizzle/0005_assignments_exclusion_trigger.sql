-- A rule that must hold even with a bug in the code: an exclusion pair of the
-- exchange is never an assignment. Drizzle cannot express a trigger, so this
-- migration is written by hand: the check function and the trigger that calls it.

CREATE OR REPLACE FUNCTION assignments_refuse_exclusion_pair() RETURNS trigger AS $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM exclusions e
    JOIN draws d ON d.id = NEW.draw_id
    WHERE e.exchange_id = d.exchange_id
      AND e.member_a_id = LEAST(NEW.santa_member_id, NEW.recipient_member_id)
      AND e.member_b_id = GREATEST(NEW.santa_member_id, NEW.recipient_member_id)
  ) THEN
    RAISE EXCEPTION 'The assignment is a pair that the exchange excludes';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;--> statement-breakpoint

CREATE TRIGGER assignments_exclusion_pair
  BEFORE INSERT ON assignments
  FOR EACH ROW EXECUTE FUNCTION assignments_refuse_exclusion_pair();
