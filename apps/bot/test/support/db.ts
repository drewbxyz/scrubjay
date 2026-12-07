import { randomBytes } from "node:crypto";
import { type SQL, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { ConfigProvider } from "effect";
import { Client, Pool } from "pg";
import { beforeAll, beforeEach, expect, inject, vi } from "vitest";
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
  // Postgres rejects concurrent clones of the same template.
  const client = new Client({ connectionString: baseUri });
  await client.connect();
  try {
    await client.query("SELECT pg_advisory_lock($1)", [ENSURE_DB_LOCK]);
    const source = template ? ` TEMPLATE "${template}"` : "";
    await client.query(`CREATE DATABASE "${dbName}"${source}`);
    await client.query(`ALTER DATABASE "${dbName}" SET timezone TO 'UTC'`);
  } finally {
    // Closing the session releases its advisory lock, including on failure.
    await client.end();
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

export function integrationDatabase() {
  let database: Awaited<ReturnType<typeof createTestDb>>;
  beforeAll(async () => {
    database = await createTestDb();
    return () => database.pool.end();
  });
  beforeEach(() => truncateAll(database.db));
  return {
    get db() {
      return database.db;
    },
    get pool() {
      return database.pool;
    },
  };
}

export function seedObservationSeries(
  db: TestDb,
  count: number,
  fields: {
    speciesCode: SQL;
    subId: SQL;
    locId: SQL;
    createdAt?: SQL;
    obsDt?: SQL;
    confirmed?: boolean;
    presenceNoted?: boolean;
  },
) {
  return db.execute(sql`
    INSERT INTO observations (
      species_code, sub_id, location_id, common_name, scientific_name,
      observation_date, created_at, how_many, observation_reviewed, observation_valid,
      has_comments, presence_noted
    )
    SELECT ${fields.speciesCode}, ${fields.subId}, ${fields.locId},
      'Vermilion Flycatcher', 'Pyrocephalus rubinus',
      ${fields.obsDt ?? sql`CURRENT_TIMESTAMP`}, ${fields.createdAt ?? sql`CURRENT_TIMESTAMP`},
      1, ${fields.confirmed ?? false}, ${fields.confirmed ?? false}, false, ${fields.presenceNoted ?? false}
    FROM generate_series(1, ${count}::int) AS i
  `);
}

export function testConfig(
  pool: Pool,
  overrides: Record<string, unknown> = {},
) {
  return ConfigProvider.layer(
    ConfigProvider.fromUnknown({
      DATABASE_URL: pool.options.connectionString,
      ...overrides,
    }),
  );
}

export function waitForBlockedLock(
  pool: Pool,
  lock: "delivery write" | "region",
) {
  const condition =
    lock === "delivery write"
      ? "relation = 'deliveries'::regclass AND mode = 'RowExclusiveLock'"
      : "locktype = 'advisory'";
  return vi.waitFor(async () => {
    const { rowCount } = await pool.query(`
      SELECT 1 FROM pg_locks WHERE ${condition} AND NOT granted
      AND database = (SELECT oid FROM pg_database WHERE datname = current_database())
    `);
    expect(rowCount).toBe(1);
  });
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
