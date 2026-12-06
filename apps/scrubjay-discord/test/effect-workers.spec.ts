import { once } from "node:events";
import { createServer } from "node:http";
import { eq, sql } from "drizzle-orm";
import { ConfigProvider, Effect, Fiber, Layer } from "effect";
import { TestClock } from "effect/testing";
import type { Pool } from "pg";
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import {
  deliveries,
  locations,
  observations,
} from "@/core/drizzle/drizzle.schema";
import type { DrizzleService } from "@/core/drizzle/drizzle.service";
import {
  createTestDb,
  seedDelivery,
  seedLocation,
  seedObservation,
  seedSubscription,
  truncateAll,
} from "@/testing/db-helpers";
import { DatabaseLive } from "../../bot/src/db/Database.js";
import { AlertQueueLive } from "../../bot/src/dispatch/AlertQueue.js";
import { AlertSender } from "../../bot/src/dispatch/AlertSender.js";
import { HealthStateLive } from "../../bot/src/health/HealthState.js";
import { Retention, RetentionLive } from "../../bot/src/Retention.js";
import { Workers, WorkersLive } from "../../bot/src/Workers.js";
import { createApp } from "../../test-api/src/app.js";

describe("Effect worker startup", () => {
  let db: DrizzleService;
  let pool: Pool;
  let baseUrl: string;
  const api = createApp();
  const requests: URL[] = [];
  let beforeResponse = (_url: URL): void | Promise<void> => {};
  let respondEmpty = false;

  // One result per response keeps each poll's new observation count fixed
  // while exercising the fixture API's real generation and authentication.
  const server = createServer(async (request, response) => {
    const url = new URL(request.url ?? "/", baseUrl);
    requests.push(new URL(url));
    url.searchParams.set("maxResults", "1");
    await beforeResponse(url);
    if (respondEmpty) {
      response.writeHead(200, { "Content-Type": "application/json" });
      response.end("[]");
      return;
    }
    request.url = `${url.pathname}${url.search}`;
    api(request, response);
  });

  const send = vi.fn(() => Effect.void);
  const config = () =>
    ConfigProvider.layer(
      ConfigProvider.fromUnknown({
        DATABASE_URL: pool.options.connectionString,
        EBIRD_BASE_URL: baseUrl,
        EBIRD_TOKEN: "test-api-key",
      }),
    );
  const workerLayer = () =>
    WorkersLive.pipe(
      Layer.provide([AlertQueueLive, HealthStateLive]),
      Layer.provide([DatabaseLive, Layer.succeed(AlertSender, { send })]),
      Layer.provide(config()),
    );

  beforeAll(async () => {
    ({ db, pool } = await createTestDb());
    await once(server.listen(0, "127.0.0.1"), "listening");
    const address = server.address();
    if (address === null || typeof address === "string") {
      throw new Error("Test eBird API did not open a TCP listener");
    }
    baseUrl = `http://127.0.0.1:${address.port}`;
  });

  afterAll(async () => {
    await Promise.all([
      pool?.end(),
      server.listening &&
        new Promise<void>((resolve, reject) =>
          server.close((error) => (error ? reject(error) : resolve())),
        ),
    ]);
  });

  beforeEach(async () => {
    send.mockClear();
    requests.length = 0;
    beforeResponse = () => {};
    respondEmpty = false;
    await truncateAll(db);
    await seedSubscription(db, { countyCode: "*" });
  });

  it("suppresses every startup batch and dispatches a region while the next poll is blocked", async () => {
    await seedSubscription(db, { stateCode: "invalid-fixture-region" });
    await seedLocation(db);
    await db.db.execute(sql`
      INSERT INTO observations (
        species_code, sub_id, location_id, common_name, scientific_name,
        observation_date, observation_reviewed, observation_valid,
        has_comments, presence_noted, how_many
      )
      SELECT 'filler', 'seed-' || i, 'L001', 'Vermilion Flycatcher',
        'Pyrocephalus rubinus', CURRENT_TIMESTAMP, true, true, false, true, 1
      FROM generate_series(1, 5000) AS i
    `);

    const quarterHour = 15 * 60_000;
    const lastQuarter = Math.floor(Date.now() / quarterHour) * quarterHour;
    await Effect.runPromise(
      TestClock.setTime(lastQuarter - 30_000).pipe(
        Effect.andThen(
          Effect.gen(function* () {
            yield* Workers;
            const startup = yield* Effect.promise(() =>
              db.db.select().from(deliveries),
            );
            expect(startup).toHaveLength(5001);
            expect(startup.every(({ status }) => status === "suppressed")).toBe(
              true,
            );
            expect(send).not.toHaveBeenCalled();
            expect(
              requests.map(({ pathname, search }) => pathname + search),
            ).toEqual(
              expect.arrayContaining([
                "/v2/data/obs/US-CA/recent/notable?back=7&detail=full",
                "/v2/data/obs/invalid-fixture-region/recent/notable?back=7&detail=full",
              ]),
            );

            const blockedResponse = Promise.withResolvers<void>();
            const polled: string[] = [];
            beforeResponse = (url) => {
              polled.push(url.pathname);
              if (polled.length === 2) return blockedResponse.promise;
              // Use the California fixture for the first scheduled request
              // regardless of PostgreSQL's order for the distinct regions.
              url.pathname = "/v2/data/obs/US-CA/recent/notable";
            };
            yield* Effect.gen(function* () {
              yield* TestClock.adjust("30 seconds");
              yield* Effect.promise(() =>
                vi.waitFor(async () => {
                  expect(polled).toHaveLength(2);
                  const rows = await db.db.select().from(deliveries);
                  expect(rows).toHaveLength(5002);
                  expect(
                    rows.filter(({ status }) => status === "sent"),
                  ).toEqual([
                    expect.objectContaining({
                      channelId: "CH1",
                      kind: "ebird",
                    }),
                  ]);
                  expect(send).toHaveBeenCalledExactlyOnceWith(
                    "CH1",
                    expect.anything(),
                  );
                }),
              );
            }).pipe(
              Effect.ensuring(Effect.sync(() => blockedResponse.resolve())),
            );
          }).pipe(Effect.provide(workerLayer())),
        ),
        Effect.provide(TestClock.layer()),
      ),
    );
  });

  it.each([
    "HTTP failure",
    "persistence failure",
    "empty response",
  ] as const)("wakes dispatch only on a successful regional poll with %s", async (outcome) => {
    const quarterHour = 15 * 60_000;
    const lastQuarter = Math.floor(Date.now() / quarterHour) * quarterHour;
    await Effect.runPromise(
      TestClock.setTime(lastQuarter + 1_000).pipe(
        Effect.andThen(
          Effect.gen(function* () {
            const workers = yield* Workers;
            yield* Effect.promise(async () => {
              await seedLocation(db);
              await seedObservation(db);
            });

            if (outcome === "HTTP failure") {
              beforeResponse = (url) => {
                url.pathname =
                  "/v2/data/obs/invalid-fixture-region/recent/notable";
              };
            }
            if (outcome === "persistence failure") {
              yield* Effect.promise(() =>
                db.db.execute(sql`
                ALTER TABLE observations
                ADD CONSTRAINT reject_regional_upsert CHECK (false) NOT VALID
              `),
              );
            }

            if (outcome !== "empty response") {
              yield* workers.ingest.pipe(
                Effect.ensuring(
                  outcome === "persistence failure"
                    ? Effect.promise(() =>
                        db.db.execute(sql`
                      ALTER TABLE observations DROP CONSTRAINT reject_regional_upsert
                    `),
                      )
                    : Effect.void,
                ),
              );
              yield* TestClock.adjust("1 minute");
              // Give any unintended wake time to reach the sender.
              yield* Effect.promise(
                () => new Promise((resolve) => setTimeout(resolve, 200)),
              );
              expect(send).not.toHaveBeenCalled();
            }

            respondEmpty = true;
            yield* workers.ingest;
            yield* Effect.promise(() =>
              vi.waitFor(async () => {
                const sent = await db.db
                  .select()
                  .from(deliveries)
                  .where(eq(deliveries.status, "sent"));
                expect(sent).toEqual([
                  expect.objectContaining({ alertId: "verfly:S001" }),
                ]);
              }),
            );
            expect(
              yield* Effect.promise(() => db.db.select().from(observations)),
            ).toHaveLength(2);
          }).pipe(Effect.provide(workerLayer())),
        ),
        Effect.provide(TestClock.layer()),
      ),
    );
  });

  it("fails worker startup when PostgreSQL refuses to record suppression", async () => {
    await db.db.execute(sql`
      ALTER TABLE deliveries
      ADD CONSTRAINT reject_startup_suppression CHECK (status <> 'suppressed')
    `);
    const lock = await pool.connect();
    try {
      await lock.query("BEGIN");
      await lock.query("LOCK TABLE deliveries IN SHARE MODE");
      await Effect.runPromise(
        Effect.gen(function* () {
          yield* TestClock.setTime(Date.now());
          const startup = yield* Effect.service(Workers).pipe(
            Effect.provide(workerLayer()),
            Effect.forkChild,
          );
          // Block the suppression write while allowing dispatch reads.
          yield* Effect.promise(() =>
            vi.waitFor(async () => {
              const pendingWrite = await pool.query(
                `SELECT 1 FROM pg_locks
                 WHERE relation = 'deliveries'::regclass
                 AND mode = 'RowExclusiveLock' AND NOT granted`,
              );
              expect(pendingWrite.rowCount).toBe(1);
            }),
          );
          // Bootstrap must finish before the next scheduled poll can wake dispatch.
          const pollsDuringBootstrap = requests.length;
          yield* TestClock.adjust("15 minutes");
          expect(requests).toHaveLength(pollsDuringBootstrap);
          expect(send).not.toHaveBeenCalled();
          yield* Effect.promise(() => lock.query("ROLLBACK"));

          const startupResult = yield* Effect.result(Fiber.join(startup));
          expect(startupResult).toMatchObject({
            _tag: "Failure",
            failure: {
              message: expect.stringMatching(
                /reject_startup_suppression|insert into/i,
              ),
            },
          });
        }).pipe(Effect.provide(TestClock.layer())),
      );

      expect(await db.db.select().from(observations)).toHaveLength(1);
      expect(await db.db.select().from(deliveries)).toHaveLength(0);
      expect(send).not.toHaveBeenCalled();
    } finally {
      await lock.query("ROLLBACK");
      lock.release();
      await db.db.execute(
        sql`ALTER TABLE deliveries DROP CONSTRAINT reject_startup_suppression`,
      );
    }
  });

  it("prunes aged history and removes orphaned locations", async () => {
    const daysAgo = (days: number) => new Date(Date.now() - days * 86_400_000);
    await seedLocation(db, { id: "old" });
    await seedLocation(db, { id: "orphan" });
    await seedLocation(db, { id: "recent" });
    await seedObservation(db, {
      createdAt: daysAgo(15),
      locId: "old",
      subId: "old",
    });
    await seedObservation(db, {
      createdAt: daysAgo(13),
      locId: "recent",
      subId: "recent",
    });
    await seedDelivery(db, { alertId: "old", sentAt: daysAgo(31) });
    await seedDelivery(db, { alertId: "null", sentAt: null });
    await seedDelivery(db, { alertId: "recent", sentAt: daysAgo(29) });

    await Effect.runPromise(
      Effect.service(Retention).pipe(
        Effect.flatten,
        Effect.provide(
          RetentionLive.pipe(
            Layer.provide(DatabaseLive),
            Layer.provide(config()),
          ),
        ),
      ),
    );

    expect(
      await db.db.select({ subId: observations.subId }).from(observations),
    ).toEqual([{ subId: "recent" }]);
    expect(await db.db.select({ id: locations.id }).from(locations)).toEqual([
      { id: "recent" },
    ]);
    expect(
      await db.db.select({ alertId: deliveries.alertId }).from(deliveries),
    ).toEqual([{ alertId: "recent" }]);
  });
});
