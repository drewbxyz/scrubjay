CREATE TABLE "ebird_taxonomy" (
	"category" text NOT NULL,
	"common_name" text NOT NULL,
	"refreshed_at" timestamp NOT NULL,
	"scientific_name" text NOT NULL,
	"species_code" text PRIMARY KEY
);
--> statement-breakpoint
DROP INDEX "common_name_channel_id_idx";--> statement-breakpoint
ALTER TABLE "filtered_species" DROP CONSTRAINT "filtered_species_common_name_channel_id_pk";--> statement-breakpoint
ALTER TABLE "filtered_species" ADD COLUMN "id" serial;--> statement-breakpoint
ALTER TABLE "filtered_species" ADD COLUMN "species_code" text;--> statement-breakpoint
ALTER TABLE "filtered_species" ADD PRIMARY KEY ("id");--> statement-breakpoint
CREATE UNIQUE INDEX "filtered_species_code_idx" ON "filtered_species" ("channel_id","species_code");--> statement-breakpoint
CREATE UNIQUE INDEX "filtered_species_legacy_name_idx" ON "filtered_species" ("channel_id","common_name") WHERE "species_code" is null;--> statement-breakpoint
CREATE INDEX "obs_checklist_common_name_idx" ON "observations" ("sub_id","common_name");