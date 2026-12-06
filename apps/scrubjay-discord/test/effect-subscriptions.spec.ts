import { ConfigProvider, Context, Effect, Layer } from "effect";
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
import type { DrizzleService } from "@/core/drizzle/drizzle.service";
import {
  createTestDb,
  seedDelivery,
  seedFilter,
  seedLocation,
  seedObservation,
  seedSubscription,
  truncateAll,
} from "@/testing/db-helpers";
import {
  type Discord,
  DiscordREST,
} from "../../bot/node_modules/dfx/dist/index.js";
import { handleInteraction } from "../../bot/src/commands/DiscordCommands.js";
import { Database, DatabaseLive } from "../../bot/src/db/Database.js";
import { handleFilterReaction } from "../../bot/src/filters/FilterReactions.js";
import {
  addChannelFilter,
  channelFilters,
  removeChannelFilter,
} from "../../bot/src/filters/Filters.js";
import {
  listSubscriptions,
  setSubscriptionActive,
  subscribe,
  subscriptionPage,
  unsubscribe,
} from "../../bot/src/subscriptions/Subscriptions.js";

const channelId = "123456789012345678";

describe("Effect subscription operations and Discord interactions", () => {
  let db: DrizzleService;
  let pool: Pool;

  const runDatabase = <A, E>(effect: Effect.Effect<A, E, Database>) =>
    Effect.runPromise(
      effect.pipe(
        Effect.provide(DatabaseLive),
        Effect.provide(
          ConfigProvider.layer(
            ConfigProvider.fromUnknown({
              DATABASE_URL: pool.options.connectionString,
            }),
          ),
        ),
      ),
    );

  const acknowledgements = vi.fn((_id, _token, _request) => Effect.void);
  const edits = vi.fn((_id, _token, _request) => Effect.void);
  const getMessage = vi.fn((_channel, _id) =>
    Effect.succeed({
      embeds: [{ title: "Vermilion Flycatcher - Santa Clara" }],
      reactions: [{ count: 3, emoji: { name: "👎" } }],
    }),
  );
  const rest = {
    createInteractionResponse: acknowledgements,
    getMessage,
    updateOriginalWebhookMessage: edits,
  } as unknown as Context.Service.Shape<typeof DiscordREST>;

  const runInteraction = (interaction: Record<string, unknown>) =>
    runDatabase(
      handleInteraction({
        application_id: "application-id",
        channel_id: channelId,
        guild_id: "guild-id",
        id: ((BigInt(Date.now()) - 1_420_070_400_000n) << 22n).toString(),
        member: { permissions: "8" },
        token: "interaction-token",
        ...interaction,
      } as unknown as Discord.APIInteraction).pipe(
        Effect.provideService(DiscordREST, rest),
      ),
    );

  beforeAll(async () => {
    ({ db, pool } = await createTestDb());
  });

  afterAll(async () => {
    await pool?.end();
  });

  beforeEach(async () => {
    vi.clearAllMocks();
    await truncateAll(db);
  });

  it("atomically suppresses only in-scope recent, unfiltered and undelivered rows", async () => {
    await seedLocation(db);
    await seedLocation(db, { countyCode: "US-CA-097", id: "L002" });
    await seedObservation(db);
    await seedObservation(db, { locId: "L002", subId: "OTHER" });
    await seedObservation(db, { comName: "Filtered bird", subId: "FILTERED" });
    await seedObservation(db, {
      createdAt: new Date(Date.now() - 9 * 86_400_000),
      subId: "AGED",
    });
    await seedObservation(db, { subId: "DELIVERED" });
    await seedFilter(db, { channelId, commonName: "Filtered bird" });
    await seedDelivery(db, {
      alertId: "verfly:DELIVERED",
      channelId,
      status: "failed",
    });

    const created = await runDatabase(
      Effect.all(
        [
          subscribe(channelId, "  us-ca-085 "),
          subscribe(channelId, "US-CA-085"),
        ],
        { concurrency: "unbounded" },
      ),
    );
    expect(created.sort()).toEqual([false, true]);
    const recorded = () =>
      pool.query("select alert_id, status from deliveries order by alert_id");
    expect((await recorded()).rows).toEqual([
      { alert_id: "verfly:DELIVERED", status: "failed" },
      { alert_id: "verfly:S001", status: "suppressed" },
    ]);

    await seedObservation(db, { subId: "LATER" });
    expect(await runDatabase(subscribe(channelId, "US-CA-085"))).toBe(false);
    expect((await recorded()).rowCount).toBe(2);

    expect(await runDatabase(subscribe(channelId, "US-CA"))).toBe(true);
    expect((await recorded()).rows).toEqual([
      { alert_id: "verfly:DELIVERED", status: "failed" },
      { alert_id: "verfly:LATER", status: "suppressed" },
      { alert_id: "verfly:OTHER", status: "suppressed" },
      { alert_id: "verfly:S001", status: "suppressed" },
    ]);

    const key = { channelId, countyCode: "*", stateCode: "US-CA" };
    const updated = await runDatabase(setSubscriptionActive(key, false));
    expect(updated).toMatchObject({
      ...key,
      active: false,
      lastUpdated: expect.any(Date),
    });
    expect(await runDatabase(listSubscriptions({ channelId }))).toHaveLength(2);
    expect(await runDatabase(unsubscribe(channelId, "US-CA"))).toBe(true);
    expect(await runDatabase(unsubscribe(channelId, "US-CA"))).toBe(false);
  });

  it("rolls back the subscription when the backfill fails", async () => {
    await seedLocation(db);
    await seedObservation(db);
    await pool.query(
      "alter table deliveries add constraint prohibit_suppression check (status <> 'suppressed')",
    );
    try {
      const outcome = await runDatabase(
        Effect.exit(subscribe(channelId, "US-CA")),
      );
      expect(outcome._tag).toBe("Failure");
      expect(await runDatabase(listSubscriptions({ channelId }))).toEqual([]);
      expect(
        (await pool.query("select count(*)::int as count from deliveries"))
          .rows,
      ).toEqual([{ count: 0 }]);
    } finally {
      await pool.query(
        "alter table deliveries drop constraint prohibit_suppression",
      );
    }
    expect(await runDatabase(subscribe(channelId, "US-CA"))).toBe(true);
  });

  it("clamps pages and returns ten rows without including other channels", async () => {
    for (let index = 0; index < 21; index++) {
      await seedSubscription(db, {
        channelId,
        countyCode: `US-CA-${String(index).padStart(3, "0")}`,
      });
    }
    await seedSubscription(db);
    const first = await runDatabase(subscriptionPage(channelId, -1));
    expect(first).toMatchObject({ page: 0, total: 21 });
    expect(first.subscriptions).toHaveLength(10);
    expect(
      await runDatabase(subscriptionPage(channelId, Number.MAX_SAFE_INTEGER)),
    ).toEqual({
      page: 2,
      subscriptions: [{ countyCode: "US-CA-020", stateCode: "US-CA" }],
      total: 21,
    });
    expect(await runDatabase(subscriptionPage("empty", 100))).toEqual({
      page: 0,
      subscriptions: [],
      total: 0,
    });
  });

  it("denies unauthorized subscription slash and component actions", async () => {
    await seedSubscription(db, { channelId });
    await runInteraction({
      data: {
        name: "subscription",
        options: [{ name: "list", type: 1 }],
        type: 1,
      },
      member: { permissions: "0" },
      type: 2,
    });
    await runInteraction({
      data: {
        component_type: 3,
        custom_id: "subscription/list/remove/0",
        values: ["US-CA-085"],
      },
      member: { permissions: "0" },
      type: 3,
    });
    expect(acknowledgements.mock.calls.map((call) => call[2].payload)).toEqual(
      Array.from({ length: 2 }, () => ({
        data: {
          allowed_mentions: { parse: [] },
          content:
            "You need the Administrator permission to manage subscriptions.",
          flags: 64,
        },
        type: 4,
      })),
    );
    expect(edits).not.toHaveBeenCalled();
    expect(await runDatabase(listSubscriptions({ channelId }))).toHaveLength(1);
  });

  it("defers ephemeral commands and component updates, and edits validation errors in place", async () => {
    await runInteraction({
      data: {
        name: "subscription",
        options: [
          {
            name: "add",
            options: [{ name: "region", type: 3, value: "US" }],
            type: 1,
          },
        ],
        type: 1,
      },
      type: 2,
    });
    expect(acknowledgements.mock.calls[0]?.[2]).toMatchObject({
      params: { with_response: true },
      payload: { data: { flags: 64 }, type: 5 },
    });
    expect(edits.mock.calls[0]?.[2].payload.content).toBe(
      "Invalid region code: US",
    );
    expect(acknowledgements).toHaveBeenCalledBefore(edits);

    await seedSubscription(db, { channelId });
    await runInteraction({
      data: {
        component_type: 3,
        custom_id: "subscription/list/remove/0",
        values: ["US-CA-085"],
      },
      type: 3,
    });
    expect(acknowledgements.mock.calls[1]?.[2].payload).toEqual({ type: 6 });
    expect(edits.mock.calls[1]?.[2].payload).toMatchObject({
      components: [],
      embeds: [{ description: "No subscriptions in this channel." }],
    });
  });

  it("adds a thumbs-down filter only when the threshold is met and is idempotent", async () => {
    const reaction = {
      channel_id: channelId,
      emoji: { name: "👎" },
      member: { user: { bot: false } },
      message_id: "message-id",
    } as Discord.GatewayMessageReactionAddDispatchData;
    const vote = (threshold: number, event = reaction) =>
      runDatabase(
        handleFilterReaction(threshold, event).pipe(
          Effect.provideService(DiscordREST, rest),
        ),
      );

    await vote(3);
    expect(getMessage).not.toHaveBeenCalled();
    await seedSubscription(db, { channelId });
    await vote(4);
    expect(await runDatabase(channelFilters(channelId))).toEqual([]);
    await vote(3);
    await vote(3);
    expect(await runDatabase(channelFilters(channelId))).toEqual([
      { channelId, commonName: "Vermilion Flycatcher" },
    ]);
    expect(
      await runDatabase(addChannelFilter(channelId, "Vermilion Flycatcher")),
    ).toBe(false);
    expect(
      await runDatabase(removeChannelFilter(channelId, "Vermilion Flycatcher")),
    ).toBe(true);
    expect(
      await runDatabase(removeChannelFilter(channelId, "Vermilion Flycatcher")),
    ).toBe(false);
  });
});
