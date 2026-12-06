CREATE TABLE "initialized_ebird_regions" (
	"state_code" text PRIMARY KEY
);
--> statement-breakpoint
INSERT INTO "initialized_ebird_regions" ("state_code")
SELECT DISTINCT "locations"."state_code"
FROM "locations"
INNER JOIN "observations" ON "observations"."location_id" = "locations"."id";
