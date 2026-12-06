import { EBirdObservation } from "@scrubjay/ebird";
import { type Discord, DiscordREST } from "dfx";
import { ConfigProvider, Context, Effect, Schema } from "effect";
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
  commands,
  handleInteraction,
} from "../../src/commands/DiscordCommands.js";
import { Database, DatabaseLive } from "../../src/db/Database.js";
import { AlertQueue, AlertQueueLive } from "../../src/dispatch/AlertQueue.js";
import { handleFilterReaction } from "../../src/filters/FilterReactions.js";
import { addChannelFilter } from "../../src/filters/Filters.js";
import { replaceTaxonomy, Taxonomy } from "../../src/filters/Taxonomy.js";
import { transformObservations } from "../../src/ingest/Observation.js";
import {
  ObservationStore,
  ObservationStoreLive,
} from "../../src/ingest/ObservationStore.js";
import {
  subscribe,
  subscriptionPage,
  unsubscribe,
} from "../../src/subscriptions/Subscriptions.js";
import type { TestDb } from "../support/db.ts";
import {
  createTestDb,
  seedDelivery,
  seedFilter,
  seedLocation,
  seedObservation,
  seedSubscription,
  truncateAll,
} from "../support/db.ts";
import { observation } from "../support/ebird.ts";

const channelId = "123456789012345678";
const flycatcher = {
  category: "species",
  commonName: "Vermilion Flycatcher",
  scientificName: "Pyrocephalus rubinus",
  speciesCode: "verfly",
};
const whistlingSwan = {
  category: "issf",
  commonName: "Tundra Swan (Whistling)",
  scientificName: "Cygnus columbianus columbianus",
  speciesCode: "tunswa1",
};

describe("Effect subscription operations and Discord interactions", () => {
  let db: TestDb;
  let pool: Pool;

  const runDatabase = <A, E>(
    effect: Effect.Effect<A, E, Database>,
    allowedStates?: string,
  ) =>
    Effect.runPromise(
      effect.pipe(
        Effect.provide(DatabaseLive),
        Effect.provide(
          ConfigProvider.layer(
            ConfigProvider.fromUnknown({
              DATABASE_URL: pool.options.connectionString,
              EBIRD_ALLOWED_STATES: allowedStates,
            }),
          ),
        ),
      ),
    );

  const savePoll = (
    subId: string,
    overrides: Partial<ReturnType<typeof observation>> = {},
  ) =>
    runDatabase(
      ObservationStore.use((store) =>
        store.save(
          "US-CA",
          transformObservations([
            Schema.decodeUnknownSync(EBirdObservation)({
              ...observation(subId),
              ...overrides,
            }),
          ]),
        ),
      ).pipe(Effect.provide(ObservationStoreLive)),
    );

  const pendingAlerts = () =>
    runDatabase(
      AlertQueue.use((queue) =>
        queue.pendingPage(new Date(Date.now() - 86_400_000)),
      ).pipe(Effect.provide(AlertQueueLive)),
    );

  const acknowledgements = vi.fn((_id, _token, _request) => Effect.void);
  const edits = vi.fn((_id, _token, _request) => Effect.void);
  const getMessage = vi.fn((_channel, _id) =>
    Effect.succeed({
      author: { id: "bot-id" },
      embeds: [
        {
          title: "Vermilion Flycatcher - Santa Clara",
          url: "https://ebird.org/checklist/S001",
        },
      ],
      reactions: [{ count: 3, emoji: { name: "👎" } }],
    }),
  );
  const rest = {
    createInteractionResponse: acknowledgements,
    getMessage,
    updateOriginalWebhookMessage: edits,
  } as unknown as Context.Service.Shape<typeof DiscordREST>;

  const runInteraction = (
    interaction: Record<string, unknown>,
    allowedStates?: string,
  ) =>
    runDatabase(
      handleInteraction({
        application_id: "application-id",
        channel: { id: channelId, type: 0 },
        guild_id: "guild-id",
        id: ((BigInt(Date.now()) - 1_420_070_400_000n) << 22n).toString(),
        member: { permissions: "8" },
        token: "interaction-token",
        ...interaction,
      } as unknown as Discord.APIInteraction).pipe(
        Effect.provideService(DiscordREST, rest),
        Effect.provideService(Taxonomy, {
          entries: () =>
            new Map([
              ["verfly", flycatcher],
              ["tunswa1", whistlingSwan],
            ]),
        }),
      ),
      allowedStates,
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
      { alert_id: "verfly:OTHER", status: "suppressed" },
      { alert_id: "verfly:S001", status: "suppressed" },
    ]);
    const pending = await pendingAlerts();
    expect(pending.map(({ subId }) => subId)).toEqual(["LATER"]);

    expect((await runDatabase(subscriptionPage(channelId, 0))).total).toBe(2);
    expect(await runDatabase(unsubscribe(channelId, "US-CA"))).toBe(true);
    expect(await runDatabase(unsubscribe(channelId, "US-CA"))).toBe(false);
  });

  it("keeps statewide pending alerts when adding a county already covered by that state", async () => {
    await seedSubscription(db, { channelId, countyCode: "*" });
    await seedLocation(db);
    await seedObservation(db);

    expect(await runDatabase(subscribe(channelId, "US-CA-085"))).toBe(true);
    expect((await pool.query("select alert_id from deliveries")).rows).toEqual(
      [],
    );
  });

  it.each([
    "unsubscribe",
    "channel gone",
  ])("suppresses the first poll after the last active subscription ends via %s", async (removal) => {
    await runDatabase(subscribe(channelId, "US-CA"));
    await savePoll("before-gap");

    if (removal === "unsubscribe") {
      await runDatabase(unsubscribe(channelId, "US-CA"));
    } else {
      await runDatabase(
        AlertQueue.use((queue) =>
          queue.recordChannelGone(channelId, [], "Channel gone"),
        ).pipe(Effect.provide(AlertQueueLive)),
      );
    }

    expect(await runDatabase(subscribe(channelId, "US-CA"))).toBe(true);
    await savePoll("during-gap");
    await savePoll("after-gap");

    const pending = await pendingAlerts();
    expect(pending.map(({ subId }) => subId)).toEqual(["after-gap"]);
  });

  it("keeps alerts live when another channel has continuously subscribed to the state", async () => {
    await runDatabase(subscribe("other-channel", "US-CA"));
    await savePoll("baseline");
    await runDatabase(subscribe(channelId, "US-CA"));
    await savePoll("new-sighting");

    const pending = await pendingAlerts();
    expect(pending.map(({ channelId, subId }) => [channelId, subId])).toEqual([
      [channelId, "new-sighting"],
      ["other-channel", "new-sighting"],
    ]);
  });

  it.each([
    false,
    true,
  ])("rolls back a failed backfill (existing inactive subscription: %s)", async (inactive) => {
    if (inactive) {
      await seedSubscription(db, { active: false, channelId, countyCode: "*" });
    }
    expect((await runDatabase(subscriptionPage(channelId, 0))).total).toBe(0);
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
      expect((await runDatabase(subscriptionPage(channelId, 0))).total).toBe(0);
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
    expect(await runDatabase(subscribe(channelId, "US-CA"))).toBe(false);
    expect(await runDatabase(subscriptionPage(channelId, 0))).toEqual({
      page: 0,
      subscriptions: [{ countyCode: "*", stateCode: "US-CA" }],
      total: 1,
    });
    expect((await pool.query("select status from deliveries")).rows).toEqual([
      { status: "suppressed" },
    ]);
  });

  it("clamps pages and returns ten rows without including other channels", async () => {
    for (let index = 0; index < 21; index++) {
      await seedSubscription(db, {
        channelId,
        countyCode: `US-CA-${String(index).padStart(3, "0")}`,
      });
    }
    await seedSubscription(db);
    await seedSubscription(db, { active: false, channelId, countyCode: "*" });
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

  it("groups subscriptions by state and keeps manual codes removable on later pages", async () => {
    await seedSubscription(db, { channelId, countyCode: "*" });
    await seedSubscription(db, { channelId });
    for (let index = 1; index <= 8; index++) {
      await seedSubscription(db, {
        channelId,
        countyCode: `US-NC-${String(index * 2 - 1).padStart(3, "0")}`,
        stateCode: "US-NC",
      });
    }
    await seedSubscription(db, {
      channelId,
      countyCode: "US-OR-999",
      stateCode: "US-OR",
    });

    await runInteraction({
      data: {
        name: "subscription",
        options: [{ name: "list", type: 1 }],
        type: 1,
      },
      type: 2,
    });
    expect(edits.mock.lastCall?.[2].payload).toMatchObject({
      components: [
        {
          components: [
            {
              custom_id: "subscription/list/remove/0",
              options: expect.arrayContaining([
                { label: "California — all counties", value: "US-CA" },
                { label: "Santa Clara, CA", value: "US-CA-085" },
              ]),
            },
          ],
        },
        {
          components: [
            { disabled: true },
            { custom_id: "subscription/list/nav/1", disabled: false },
          ],
        },
      ],
      embeds: [
        {
          fields: expect.arrayContaining([
            { name: "California", value: "• All counties\n• Santa Clara" },
            expect.objectContaining({ name: "North Carolina" }),
          ]),
          footer: { text: "1–10 of 11 subscriptions" },
        },
      ],
    });

    await runInteraction({
      data: { component_type: 2, custom_id: "subscription/list/nav/1" },
      type: 3,
    });
    expect(edits.mock.lastCall?.[2].payload).toMatchObject({
      components: [
        {
          components: [
            {
              custom_id: "subscription/list/remove/1",
              options: [{ label: "US-OR-999", value: "US-OR-999" }],
            },
          ],
        },
        {
          components: [
            { custom_id: "subscription/list/nav/0", disabled: false },
            { disabled: true },
          ],
        },
      ],
      embeds: [
        {
          fields: [{ name: "Oregon", value: "• US-OR-999" }],
          footer: { text: "11 of 11 subscriptions" },
        },
      ],
    });

    await runInteraction({
      data: {
        component_type: 3,
        custom_id: "subscription/list/remove/1",
        values: ["US-OR-999"],
      },
      type: 3,
    });
    expect(edits.mock.lastCall?.[2].payload).toMatchObject({
      components: [
        { components: [{ custom_id: "subscription/list/remove/0" }] },
      ],
      embeds: [{ footer: { text: "10 subscriptions" } }],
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
    expect((await runDatabase(subscriptionPage(channelId, 0))).total).toBe(1);
  });

  it("suggests only this channel's active subscriptions for removal", async () => {
    expect(commands).toContainEqual(
      expect.objectContaining({
        name: "subscription",
        options: expect.arrayContaining([
          expect.objectContaining({
            name: "remove",
            options: [
              expect.objectContaining({ autocomplete: true, name: "region" }),
            ],
          }),
        ]),
      }),
    );
    await seedSubscription(db, { channelId });
    await seedSubscription(db, {
      channelId,
      countyCode: "*",
      stateCode: "US-PA",
    });
    await seedSubscription(db, {
      channelId,
      countyCode: "CA-ON-123",
      stateCode: "CA-ON",
    });
    await seedSubscription(db, {
      channelId: "another-channel",
      countyCode: "US-CA-001",
    });
    await seedSubscription(db, {
      active: false,
      channelId,
      countyCode: "US-CA-037",
    });

    const remove = (value: string, focused: boolean, permissions = "8") =>
      runInteraction(
        {
          data: {
            name: "subscription",
            options: [
              {
                name: "remove",
                options: [{ focused, name: "region", type: 3, value }],
                type: 1,
              },
            ],
            type: 1,
          },
          member: { permissions },
          type: focused ? 4 : 2,
        },
        "US-CA",
      );
    const choices = async (value: string, permissions?: string) => {
      await remove(value, true, permissions);
      expect(acknowledgements.mock.lastCall?.[2]).toMatchObject({
        params: { with_response: true },
        payload: { type: 8 },
      });
      return acknowledgements.mock.lastCall?.[2].payload.data.choices;
    };
    const pennsylvania = {
      name: "Pennsylvania — all counties",
      value: "US-PA",
    };
    expect(await choices("")).toEqual([
      { name: "CA-ON-123", value: "CA-ON-123" },
      pennsylvania,
      { name: "Santa Clara, CA", value: "US-CA-085" },
    ]);
    expect(await choices("santa cl")).toEqual([
      { name: "Santa Clara, CA", value: "US-CA-085" },
    ]);
    expect(await choices("pen")).toEqual([pennsylvania]);
    expect(await choices("")).toHaveLength(3);
    expect(await choices("", "0")).toEqual([]);

    await remove(pennsylvania.value, false);
    expect(edits.mock.lastCall?.[2].payload.content).toBe(
      "Unsubscribed from eBird observations for Pennsylvania — all counties.",
    );
    expect(await choices("pen")).toEqual([]);
    await remove(" ca-on-123 ", false);
    expect(await choices("")).toEqual([
      { name: "Santa Clara, CA", value: "US-CA-085" },
    ]);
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
      embeds: [
        {
          description:
            "This channel has no subscriptions yet. Use `/subscription add` to choose a region.",
        },
      ],
    });
  });

  it("migrates exact legacy names, drops confirmed renames, and preserves ambiguous or unknown names", async () => {
    await seedLocation(db);
    await seedObservation(db, { comName: "Old Flycatcher" });
    await seedObservation(db, {
      comName: "Shared Name",
      speciesCode: "sharedold",
      subId: "S002",
    });
    for (const commonName of [
      "Northern Cardinal",
      "Old Flycatcher",
      "Shared Name",
      "Unknown Name",
    ]) {
      await seedFilter(db, { channelId, commonName });
    }

    const rows = [
      flycatcher,
      { ...flycatcher, commonName: "Northern Cardinal", speciesCode: "norcar" },
      { ...flycatcher, commonName: "Shared Name", speciesCode: "sharednew" },
    ];
    await runDatabase(replaceTaxonomy(rows, new Date()));
    await runDatabase(replaceTaxonomy(rows, new Date()));
    await expect(
      runDatabase(replaceTaxonomy([flycatcher, flycatcher], new Date())),
    ).rejects.toThrow();
    expect(
      (await pool.query("select count(*)::int from ebird_taxonomy")).rows,
    ).toEqual([{ count: 3 }]);

    expect(
      (
        await pool.query(
          "select common_name, species_code from filtered_species order by common_name",
        )
      ).rows,
    ).toEqual([
      { common_name: "Northern Cardinal", species_code: "norcar" },
      { common_name: "Shared Name", species_code: null },
      { common_name: "Unknown Name", species_code: null },
    ]);
  });

  it("suggests a subspecies by scientific name and filters only that eBird taxon", async () => {
    const filter = (action: string, value = "", autocomplete = false) =>
      runInteraction({
        data: {
          name: "filter",
          options: [
            {
              name: action,
              options:
                action === "list"
                  ? []
                  : [
                      {
                        focused: autocomplete,
                        name: "species",
                        type: 3,
                        value,
                      },
                    ],
              type: 1,
            },
          ],
          type: 1,
        },
        type: autocomplete ? 4 : 2,
      });
    await seedSubscription(db, { channelId });

    await filter("add", "Cygnus columbianus columbianus", true);
    expect(acknowledgements.mock.lastCall?.[2]).toMatchObject({
      payload: {
        data: {
          choices: [
            {
              name: "Tundra Swan (Whistling) (tunswa1) · Subspecies",
              value: "tunswa1",
            },
          ],
        },
      },
    });
    await filter("add", "tunswa1");
    await savePoll("whistling", {
      comName: whistlingSwan.commonName,
      sciName: whistlingSwan.scientificName,
      speciesCode: whistlingSwan.speciesCode,
    });
    await savePoll("species", {
      comName: "Tundra Swan",
      speciesCode: "tunswa",
    });
    await savePoll("bewicks", {
      comName: "Tundra Swan (Bewick's)",
      speciesCode: "bewswa1",
    });
    expect(
      (await pendingAlerts()).map(({ speciesCode }) => speciesCode).sort(),
    ).toEqual(["bewswa1", "tunswa"]);

    await filter("list");
    expect(edits.mock.lastCall?.[2]).toMatchObject({
      payload: {
        embeds: [{ description: "• Tundra Swan (Whistling) · Subspecies" }],
      },
    });
    await filter("remove", "", true);
    expect(acknowledgements.mock.lastCall?.[2]).toMatchObject({
      payload: {
        data: {
          choices: [
            {
              name: "Tundra Swan (Whistling) (tunswa1) · Subspecies",
              value: expect.stringMatching(/^filter:/),
            },
          ],
        },
      },
    });
    await filter("remove", "tunswa1");
    await savePoll("new-whistling", {
      comName: whistlingSwan.commonName,
      speciesCode: whistlingSwan.speciesCode,
    });
    expect((await pendingAlerts()).map(({ subId }) => subId).sort()).toEqual([
      "bewicks",
      "new-whistling",
      "species",
    ]);
  });

  it("paginates the private filter list and clamps stale page requests", async () => {
    for (let n = 1; n <= 11; n += 1) {
      await seedFilter(db, {
        channelId,
        commonName: `Species ${String(n).padStart(2, "0")}`,
        speciesCode: `code${n}`,
      });
    }
    await runInteraction({
      data: { name: "filter", options: [{ name: "list", type: 1 }], type: 1 },
      type: 2,
    });
    expect(acknowledgements.mock.lastCall?.[2]).toMatchObject({
      payload: { data: { flags: 64 }, type: 5 },
    });
    expect(edits.mock.lastCall?.[2]).toMatchObject({
      payload: {
        components: [{ components: [{ disabled: true }, { disabled: false }] }],
        embeds: [{ footer: { text: "1–10 of 11 · Use /filter remove" } }],
      },
    });
    await runInteraction({
      data: { component_type: 2, custom_id: "filter/list/nav/99" },
      type: 3,
    });
    expect(edits.mock.lastCall?.[2]).toMatchObject({
      payload: {
        components: [{ components: [{ disabled: false }, { disabled: true }] }],
        embeds: [
          {
            description: "• Species 11",
            footer: { text: "11 of 11 · Use /filter remove" },
          },
        ],
      },
    });
  });

  it("adds and lists code-keyed filters, suggests only channel filters, and removes without replay", async () => {
    const filter = (
      action: string,
      value = "",
      autocomplete = false,
      permissions = "8",
    ) =>
      runInteraction({
        data: {
          name: "filter",
          options: [
            {
              name: action,
              options:
                action === "list"
                  ? []
                  : [
                      {
                        focused: autocomplete,
                        name: "species",
                        type: 3,
                        value,
                      },
                    ],
              type: 1,
            },
          ],
          type: 1,
        },
        member: { permissions },
        type: autocomplete ? 4 : 2,
      });
    await seedLocation(db);
    await seedSubscription(db, { channelId });
    await seedObservation(db, { comName: "Renamed Flycatcher" });
    await seedFilter(db, {
      channelId: "other-channel",
      commonName: "Northern Cardinal",
    });
    await seedFilter(db, { channelId, commonName: "Old Name" });

    await filter("add", "pyrocephalus", true);
    expect(acknowledgements.mock.lastCall?.[2]).toMatchObject({
      payload: {
        data: {
          choices: [{ name: "Vermilion Flycatcher (verfly)", value: "verfly" }],
        },
      },
    });
    await filter("add", "verfly", false, "0");
    expect((await pendingAlerts()).map(({ subId }) => subId)).toEqual(["S001"]);
    await filter("add", "verfly");
    expect(edits.mock.lastCall?.[2]).toMatchObject({
      payload: {
        content:
          "Now filtering alerts for Vermilion Flycatcher (verfly) in this channel.",
      },
    });
    expect(await pendingAlerts()).toEqual([]);

    await filter("list");
    expect(edits.mock.lastCall?.[2]).toMatchObject({
      payload: {
        components: [],
        embeds: [
          {
            description:
              "• Old Name · Legacy name filter\n• Vermilion Flycatcher",
            footer: { text: "2 filters · Use /filter remove" },
            title: "Channel filters",
          },
        ],
      },
    });

    await filter("remove", "", true);
    expect(acknowledgements.mock.lastCall?.[2]).toMatchObject({
      payload: {
        data: {
          choices: [
            { name: "Old Name", value: expect.stringMatching(/^filter:\d+$/) },
            {
              name: "Vermilion Flycatcher (verfly)",
              value: expect.stringMatching(/^filter:\d+$/),
            },
          ],
        },
      },
    });
    await filter("remove", "verfly");
    expect(edits.mock.lastCall?.[2]).toMatchObject({
      payload: {
        content:
          "Resumed alerts for Vermilion Flycatcher (verfly) in this channel.",
      },
    });
    await seedObservation(db, { subId: "S003" });
    expect((await pendingAlerts()).map(({ subId }) => subId)).toEqual(["S003"]);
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
        handleFilterReaction("bot-id", threshold, event).pipe(
          Effect.provideService(DiscordREST, rest),
          Effect.provideService(Taxonomy, { entries: () => new Map() }),
        ),
      );

    const filters = async () =>
      (
        await pool.query(
          'select common_name as "commonName" from filtered_species where channel_id = $1',
          [channelId],
        )
      ).rows;

    await vote(3);
    expect(getMessage).not.toHaveBeenCalled();
    await seedSubscription(db, { channelId });
    await seedLocation(db);
    await seedObservation(db);
    getMessage.mockReturnValueOnce(
      Effect.succeed({
        author: { id: "another-bot" },
        embeds: [
          {
            title: "Unrelated species",
            url: "https://ebird.org/checklist/S001",
          },
        ],
        reactions: [{ count: 4, emoji: { name: "👎" } }],
      }),
    );
    await vote(3);
    expect(await filters()).toEqual([]);
    await vote(4);
    expect(await filters()).toEqual([]);
    await vote(3);
    await vote(3);
    expect(await filters()).toEqual([{ commonName: "Vermilion Flycatcher" }]);
    expect(await runDatabase(addChannelFilter(channelId, flycatcher))).toBe(
      false,
    );
  });

  it.each([
    {
      catalog: [],
      expected: "verfly",
      footer: { text: "eBird taxon: verfly" },
    },
    { catalog: [flycatcher], expected: "verfly", footer: undefined },
    {
      catalog: [flycatcher, { ...flycatcher, speciesCode: "other" }],
      expected: undefined,
      footer: undefined,
    },
  ])("resolves reactions after observation retention with footer $footer and expected code $expected", async ({
    footer,
    catalog,
    expected,
  }) => {
    await seedSubscription(db, { channelId });
    getMessage.mockImplementationOnce(() =>
      Effect.succeed({
        author: { id: "bot-id" },
        embeds: [
          {
            footer,
            title: "Vermilion Flycatcher - Santa Clara",
            url: "https://ebird.org/checklist/S001",
          },
        ],
        reactions: [{ count: 3, emoji: { name: "👎" } }],
      }),
    );
    const reaction = {
      channel_id: channelId,
      emoji: { name: "👎" },
      member: { user: { bot: false } },
      message_id: "message-id",
    } as Discord.GatewayMessageReactionAddDispatchData;
    await runDatabase(
      handleFilterReaction("bot-id", 3, reaction).pipe(
        Effect.provideService(DiscordREST, rest),
        Effect.provideService(Taxonomy, {
          entries: () =>
            new Map(catalog.map((taxon) => [taxon.speciesCode, taxon])),
        }),
      ),
    );
    const { rows } = await pool.query(
      "select species_code from filtered_species where channel_id = $1",
      [channelId],
    );
    expect(rows).toEqual(expected ? [{ species_code: expected }] : []);
  });
});
