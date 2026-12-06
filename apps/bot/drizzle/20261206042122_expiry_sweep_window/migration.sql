CREATE TABLE "expiry_sweep" (
	"singleton" boolean PRIMARY KEY DEFAULT true,
	"revision" bigint DEFAULT 0 NOT NULL,
	"covered_from" timestamp,
	"covered_through" timestamp
);

--> statement-breakpoint
INSERT INTO expiry_sweep (singleton) VALUES (true);
--> statement-breakpoint
-- Always advance revision on relevant writes. A sweep can be in flight even
-- when the committed checkpoint does not yet cover the affected observation.
CREATE FUNCTION rewind_expiry_for_inserts() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE earliest timestamp;
BEGIN
  SELECT min(created_at) INTO earliest FROM inserted;
  IF earliest IS NOT NULL THEN
    UPDATE expiry_sweep SET revision = revision + 1,
      covered_through = CASE WHEN covered_through IS NOT NULL
        THEN least(covered_through, earliest) END WHERE singleton;
  END IF;
  RETURN NULL;
END $$;
--> statement-breakpoint
CREATE TRIGGER expiry_observations_insert AFTER INSERT ON observations
REFERENCING NEW TABLE AS inserted FOR EACH STATEMENT EXECUTE FUNCTION rewind_expiry_for_inserts();
--> statement-breakpoint
CREATE FUNCTION invalidate_expiry_window() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF NOT EXISTS (SELECT FROM removed) THEN RETURN NULL; END IF;
  END IF;
  UPDATE expiry_sweep SET revision = revision + 1, covered_from = NULL,
    covered_through = NULL WHERE singleton;
  RETURN NULL;
END $$;
--> statement-breakpoint
CREATE TRIGGER expiry_observation_edit AFTER UPDATE ON observations FOR EACH ROW
WHEN ((OLD.species_code,OLD.sub_id,OLD.created_at,OLD.common_name,OLD.location_id)
  IS DISTINCT FROM (NEW.species_code,NEW.sub_id,NEW.created_at,NEW.common_name,NEW.location_id))
EXECUTE FUNCTION invalidate_expiry_window();
--> statement-breakpoint
CREATE TRIGGER expiry_location_edit AFTER UPDATE ON locations FOR EACH ROW
WHEN ((OLD.state_code,OLD.county_code) IS DISTINCT FROM (NEW.state_code,NEW.county_code))
EXECUTE FUNCTION invalidate_expiry_window();
--> statement-breakpoint
CREATE TRIGGER expiry_subscription_add AFTER INSERT ON channel_ebird_subscriptions
FOR EACH ROW WHEN (NEW.active) EXECUTE FUNCTION invalidate_expiry_window();
--> statement-breakpoint
CREATE TRIGGER expiry_subscription_edit AFTER UPDATE ON channel_ebird_subscriptions FOR EACH ROW
WHEN (NEW.active AND (OLD.channel_id,OLD.state_code,OLD.county_code,OLD.active)
  IS DISTINCT FROM (NEW.channel_id,NEW.state_code,NEW.county_code,NEW.active))
EXECUTE FUNCTION invalidate_expiry_window();
--> statement-breakpoint
CREATE TRIGGER expiry_filter_remove AFTER DELETE ON filtered_species
REFERENCING OLD TABLE AS removed FOR EACH STATEMENT EXECUTE FUNCTION invalidate_expiry_window();
--> statement-breakpoint
CREATE TRIGGER expiry_filter_edit AFTER UPDATE ON filtered_species FOR EACH ROW
WHEN ((OLD.channel_id,OLD.common_name) IS DISTINCT FROM (NEW.channel_id,NEW.common_name))
EXECUTE FUNCTION invalidate_expiry_window();
--> statement-breakpoint
CREATE TRIGGER expiry_filter_truncate AFTER TRUNCATE ON filtered_species
FOR EACH STATEMENT EXECUTE FUNCTION invalidate_expiry_window();
--> statement-breakpoint
CREATE TRIGGER expiry_delivery_remove AFTER DELETE ON deliveries
REFERENCING OLD TABLE AS removed FOR EACH STATEMENT EXECUTE FUNCTION invalidate_expiry_window();
--> statement-breakpoint
CREATE TRIGGER expiry_delivery_edit AFTER UPDATE ON deliveries FOR EACH ROW
WHEN ((OLD.alert_kind,OLD.alert_id,OLD.channel_id) IS DISTINCT FROM (NEW.alert_kind,NEW.alert_id,NEW.channel_id))
EXECUTE FUNCTION invalidate_expiry_window();
--> statement-breakpoint
CREATE TRIGGER expiry_delivery_truncate AFTER TRUNCATE ON deliveries
FOR EACH STATEMENT EXECUTE FUNCTION invalidate_expiry_window();
