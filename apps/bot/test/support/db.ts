import { randomBytes } from "node:crypto";
import { sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { inject } from "vitest";
import {
  channelEBirdSubscriptions,
  deliveries,
  filteredSpecies,
  locations,
  observations,
} from "../../src/db/schema.ts";
export type TestDb = ReturnType<typeof drizzle>;

declare module "vitest" {
  export interface ProvidedContext {
    postgres: { baseUrl: string; template: string };
  }
}

const ENSURE_DB_LOCK = 727_001;

export function dbUri(baseUri: string, dbName: string): string {
  const url = new URL(baseUri);
  url.pathname = `/${dbName}`;
  return url.toString();
}

async function ensureWorkerDatabase(
  baseUri: string,
  dbName: string,
  template?: string,
) {
  // Serialize CREATE DATABASE calls: concurrent clones of the same template
  // fail in Postgres, and pg advisory locks are session-scoped, so lock and
  // unlock must happen on one dedicated client.
  const pool = new Pool({ connectionString: baseUri, max: 1 });
  try {
    const client = await pool.connect();
    try {
      await client.query("SELECT pg_advisory_lock($1)", [ENSURE_DB_LOCK]);
      try {
        const source = template ? ` TEMPLATE "${template}"` : "";
        await client.query(`CREATE DATABASE "${dbName}"${source}`);
        await client.query(`ALTER DATABASE "${dbName}" SET timezone TO 'UTC'`);
      } finally {
        await client.query("SELECT pg_advisory_unlock($1)", [ENSURE_DB_LOCK]);
      }
    } finally {
      client.release();
    }
  } finally {
    await pool.end();
  }
}

export async function createTestDb({ migrated = true } = {}) {
  const { baseUrl, template } = inject("postgres");
  const dbName = `${template}_${randomBytes(6).toString("hex")}`;
  await ensureWorkerDatabase(baseUrl, dbName, migrated ? template : undefined);

  const pool = new Pool({ connectionString: dbUri(baseUrl, dbName) });
  const db = drizzle({ client: pool });
  return { db, pool };
}

export async function truncateAll(db: TestDb) {
  await db.execute(
    sql`TRUNCATE observations, locations, channel_ebird_subscriptions, filtered_species, deliveries, initialized_ebird_regions, ebird_taxonomy CASCADE`,
  );
}

export async function seedLocation(
  db: TestDb,
  overrides: Partial<typeof locations.$inferInsert> = {},
) {
  const row = {
    county: "Santa Clara",
    countyCode: "US-CA-085",
    id: "L001",
    isPrivate: false,
    lat: 37.3,
    lng: -122.0,
    name: "Test Hotspot",
    state: "California",
    stateCode: "US-CA",
    ...overrides,
  };
  await db.insert(locations).values(row).onConflictDoNothing();
  return row;
}

export async function seedObservation(
  db: TestDb,
  overrides: Partial<typeof observations.$inferInsert> = {},
) {
  const row = {
    audioCount: 0,
    comName: "Vermilion Flycatcher",
    createdAt: new Date(),
    hasComments: false,
    howMany: 1,
    locId: "L001",
    obsDt: new Date(),
    obsReviewed: false,
    obsValid: false,
    photoCount: 0,
    presenceNoted: false,
    sciName: "Pyrocephalus rubinus",
    speciesCode: "verfly",
    subId: "S001",
    videoCount: 0,
    ...overrides,
  };
  await db.insert(observations).values(row);
  return row;
}

export async function seedSubscription(
  db: TestDb,
  overrides: Partial<typeof channelEBirdSubscriptions.$inferInsert> = {},
) {
  const row = {
    active: true,
    channelId: "CH1",
    countyCode: "US-CA-085",
    stateCode: "US-CA",
    ...overrides,
  };
  await db.insert(channelEBirdSubscriptions).values(row);
  return row;
}

export async function seedFilter(
  db: TestDb,
  overrides: Partial<typeof filteredSpecies.$inferInsert> = {},
) {
  const row = {
    channelId: "CH1",
    commonName: "Vermilion Flycatcher",
    ...overrides,
  };
  await db.insert(filteredSpecies).values(row);
  return row;
}

export async function seedDelivery(
  db: TestDb,
  overrides: Partial<typeof deliveries.$inferInsert> = {},
) {
  const row = {
    alertId: "verfly:S001",
    channelId: "CH1",
    kind: "ebird",
    ...overrides,
  };
  await db.insert(deliveries).values(row);
  return row;
}
