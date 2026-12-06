import {
  boolean,
  integer,
  pgTable,
  text,
  timestamp,
} from "drizzle-orm/pg-core";

// The read projection of the tables owned by the existing Nest migrations.
export const observations = pgTable("observations", {
  audioCount: integer("audio_count").notNull(),
  comName: text("common_name").notNull(),
  createdAt: timestamp("created_at").notNull(),
  howMany: integer("how_many").notNull(),
  locId: text("location_id").notNull(),
  obsDt: timestamp("observation_date").notNull(),
  obsReviewed: boolean("observation_reviewed").notNull(),
  obsValid: boolean("observation_valid").notNull(),
  photoCount: integer("photo_count").notNull(),
  sciName: text("scientific_name").notNull(),
  speciesCode: text("species_code").notNull(),
  subId: text("sub_id").notNull(),
  videoCount: integer("video_count").notNull(),
});

export const locations = pgTable("locations", {
  county: text("county").notNull(),
  countyCode: text("county_code").notNull(),
  id: text("id").notNull(),
  isPrivate: boolean("is_private").notNull(),
  name: text("name").notNull(),
  state: text("state").notNull(),
  stateCode: text("state_code").notNull(),
});

export const channelEBirdSubscriptions = pgTable(
  "channel_ebird_subscriptions",
  {
    active: boolean("active").notNull(),
    channelId: text("channel_id").notNull(),
    countyCode: text("county_code").notNull(),
    stateCode: text("state_code").notNull(),
  },
);

export const filteredSpecies = pgTable("filtered_species", {
  channelId: text("channel_id").notNull(),
  commonName: text("common_name").notNull(),
});

export const deliveries = pgTable("deliveries", {
  alertId: text("alert_id").notNull(),
  channelId: text("channel_id").notNull(),
  kind: text("alert_kind").notNull(),
});
