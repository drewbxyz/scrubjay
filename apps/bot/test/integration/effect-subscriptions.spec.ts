import { EBirdObservation } from "@scrubjay/ebird";
import { type Discord, DiscordREST, Ix } from "dfx";
import { handlers } from "dfx/Interactions/handlers";
import { Context, Effect, Layer, Metric, Schema } from "effect";
import type { Pool } from "pg";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { filterInteractions } from "../../src/commands/FilterCommand.js";
import { withInteractionCallbacks } from "../../src/commands/InteractionResponse.js";
import {
  subscriptionDefinition,
  subscriptionInteractions,
} from "../../src/commands/SubscriptionCommand.js";
import { Database, DatabaseLive } from "../../src/db/Database.js";
import { AlertQueue, AlertQueueLive } from "../../src/dispatch/AlertQueue.js";
import { handleFilterReaction } from "../../src/filters/FilterReactions.js";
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
  testConfig,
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
          testConfig(pool, { EBIRD_ALLOWED_STATES: allowedStates }),
        ),
      ),
    );

  const subscribeRegion = (code: string, channel = channelId) =>
    runDatabase(subscribe(channel, code));
  const page = (requested = 0, channel = channelId) =>
    runDatabase(subscriptionPage(channel, requested));

  const savePoll = (subId: string) =>
    runDatabase(
      ObservationStore.use((store) =>
        store.save(
          "US-CA",
          transformObservations([
            Schema.decodeUnknownSync(EBirdObservation)(observation(subId)),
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

  const pendingIds = async () =>
    (await pendingAlerts()).map(({ subId }) => subId).sort();
  const rows = async (query: string, values?: string[]) =>
    (await pool.query(query, values)).rows;
  const acknowledgements = vi.fn((_id, _token, _request) => Effect.void);
  const edits = vi.fn((_id, _token, _request) => Effect.void);
  const lastEdit = () => edits.mock.lastCall?.[2].payload;
  const lastAck = () => acknowledgements.mock.lastCall?.[2].payload;
  const alertMessage = (author = "bot-id", footer?: { text: string }) =>
    Effect.succeed({
      author: { id: author },
      embeds: [
        {
          footer,
          title: "Vermilion Flycatcher - Santa Clara",
          url: "https://ebird.org/checklist/S001",
        },
      ],
      reactions: [{ count: 3, emoji: { name: "👎" } }],
    });
  const getMessage = vi.fn((_channel, _id) => alertMessage());
  const rest = {
    createInteractionResponse: acknowledgements,
    getMessage,
    updateOriginalWebhookMessage: edits,
  } as unknown as Context.Service.Shape<typeof DiscordREST>;

  const withDiscord = (catalog: (typeof flycatcher)[]) =>
    Layer.merge(
      Layer.succeed(DiscordREST, rest),
      Layer.succeed(Taxonomy, {
        entries: () =>
          new Map(catalog.map((taxon) => [taxon.speciesCode, taxon])),
      }),
    );
  const reaction = {
    channel_id: channelId,
    emoji: { name: "👎" },
    member: { user: { bot: false } },
    message_id: "message-id",
  } as Discord.GatewayMessageReactionAddDispatchData;
  const vote = (threshold: number, catalog: (typeof flycatcher)[] = []) =>
    runDatabase(
      handleFilterReaction("bot-id", threshold, reaction).pipe(
        Effect.provide(withDiscord(catalog)),
      ),
    );

  const runInteraction = (
    interaction: Record<string, unknown>,
    allowedStates?: string,
  ) =>
    runDatabase(
      Effect.gen(function* () {
        const fixtureInteraction = {
          application_id: "application-id",
          channel: { id: channelId, type: 0 },
          guild_id: "guild-id",
          id: ((BigInt(Date.now()) - 1_420_070_400_000n) << 22n).toString(),
          member: { permissions: "8" },
          token: "interaction-token",
          ...interaction,
        } as unknown as Discord.APIInteraction;
        const subscriptions = yield* subscriptionInteractions;
        const filters = yield* filterInteractions;
        const callbacks = withInteractionCallbacks(yield* DiscordREST);
        const dispatch = handlers(
          subscriptions.concat(filters).definitions,
          (ix, payload) =>
            callbacks
              .createInteractionResponse(ix.id, ix.token, { payload })
              .pipe(Effect.asVoid),
        );
        yield* dispatch[fixtureInteraction.type](fixtureInteraction).pipe(
          Effect.provideService(Ix.Interaction, fixtureInteraction),
          Effect.catchTag("DefinitionNotFound", () => Effect.void),
        );
      }).pipe(Effect.provide(withDiscord([flycatcher, whistlingSwan]))),
      allowedStates,
    );

  const component = (id: string, value?: string, permissions = "8") =>
    runInteraction({
      data:
        value === undefined
          ? { component_type: 2, custom_id: id }
          : { component_type: 3, custom_id: id, values: [value] },
      member: { permissions },
      type: 3,
    });

  const slash = (
    name: "filter" | "subscription",
    action: string,
    value?: string,
    autocomplete = false,
    permissions = "8",
    allowedStates?: string,
  ) => {
    const input = {
      focused: autocomplete,
      name: name === "filter" ? "species" : "region",
      type: 3,
      value,
    };
    return runInteraction(
      {
        data: {
          name,
          options: [
            {
              name: action,
              options: value === undefined ? [] : [input],
              type: 1,
            },
          ],
          type: 1,
        },
        member: { permissions },
        type: autocomplete ? 4 : 2,
      },
      allowedStates,
    );
  };

  const regionChoices = async (
    action: "add" | "remove",
    query: string,
    allowedStates: string,
    permissions = "8",
  ) => {
    await slash(
      "subscription",
      action,
      query,
      true,
      permissions,
      allowedStates,
    );
    expect(acknowledgements.mock.lastCall?.[2]).toMatchObject({
      params: { with_response: true },
      payload: { type: 8 },
    });
    return lastAck().data.choices as { name: string; value: string }[];
  };

  beforeAll(async () => {
    ({ db, pool } = await createTestDb());
    return () => pool.end();
  });

  beforeEach(async () => {
    vi.clearAllMocks();
    await truncateAll(db);
  });

  it("records latency by command operation and leaves autocomplete out of those metrics", async () => {
    const durations = async () =>
      (await Effect.runPromise(Metric.snapshot)).filter(
        (metric) => metric.id === "scrubjay.command.duration",
      );
    await slash("subscription", "add", "US-CA");
    await component("subscription/list/nav/0");
    const before = await durations();
    expect(before).toEqual(
      expect.arrayContaining(
        ["subscription add", "onSubscriptionListNav"].map((command) =>
          expect.objectContaining({
            attributes: expect.objectContaining({ command }),
          }),
        ),
      ),
    );
    await slash("subscription", "add", "California", true);
    expect(await durations()).toEqual(before);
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
      rows("select alert_id, status from deliveries order by alert_id");
    expect(await recorded()).toEqual([
      { alert_id: "verfly:DELIVERED", status: "failed" },
      { alert_id: "verfly:S001", status: "suppressed" },
    ]);

    await seedObservation(db, { subId: "LATER" });
    expect(await subscribeRegion("US-CA-085")).toBe(false);
    expect((await recorded()).length).toBe(2);

    expect(await subscribeRegion("US-CA")).toBe(true);
    expect(await recorded()).toEqual([
      { alert_id: "verfly:DELIVERED", status: "failed" },
      { alert_id: "verfly:OTHER", status: "suppressed" },
      { alert_id: "verfly:S001", status: "suppressed" },
    ]);
    expect(await pendingIds()).toEqual(["LATER"]);

    await seedObservation(db, { locId: "L002", subId: "COUNTY-LATER" });
    expect(await subscribeRegion("US-CA-097")).toBe(true);
    expect(await pendingIds()).toEqual(["COUNTY-LATER", "LATER"]);
    expect(await runDatabase(unsubscribe(channelId, "US-CA"))).toBe(true);
    expect(await runDatabase(unsubscribe(channelId, "US-CA"))).toBe(false);
  });

  it.each([
    "unsubscribe",
    "channel gone",
  ])("suppresses the first poll after the last active subscription ends via %s", async (removal) => {
    await subscribeRegion("US-CA");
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

    expect(await subscribeRegion("US-CA")).toBe(true);
    await savePoll("during-gap");
    await savePoll("after-gap");

    expect(await pendingIds()).toEqual(["after-gap"]);
  });

  it("keeps alerts live when another channel has continuously subscribed to the state", async () => {
    await subscribeRegion("US-CA", "other-channel");
    await savePoll("baseline");
    await subscribeRegion("US-CA");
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
    await seedLocation(db);
    await seedObservation(db);
    await pool.query(
      "alter table deliveries add constraint prohibit_suppression check (status <> 'suppressed')",
    );
    try {
      await expect(subscribeRegion("US-CA")).rejects.toThrow();
      expect((await page()).total).toBe(0);
      expect(await rows("select status from deliveries")).toEqual([]);
    } finally {
      await pool.query(
        "alter table deliveries drop constraint prohibit_suppression",
      );
    }
    expect(await subscribeRegion("US-CA")).toBe(true);
    expect(await page()).toEqual({
      page: 0,
      subscriptions: [{ countyCode: "*", stateCode: "US-CA" }],
      total: 1,
    });
    expect(await rows("select status from deliveries")).toEqual([
      { status: "suppressed" },
    ]);
  });

  it("groups subscriptions by state and keeps manual codes removable on later pages", async () => {
    await seedSubscription(db, { channelId, countyCode: "*" });
    await seedSubscription(db, { channelId });
    const seedCounties = async (from: number, to: number) => {
      for (let index = from; index <= to; index++) {
        await seedSubscription(db, {
          channelId,
          countyCode: `US-NC-${String(index * 2 - 1).padStart(3, "0")}`,
          stateCode: "US-NC",
        });
      }
    };
    await seedCounties(1, 8);
    await seedSubscription(db, {
      channelId,
      countyCode: "US-OR-999",
      stateCode: "US-OR",
    });

    await seedSubscription(db); // A different channel.
    await seedSubscription(db, {
      active: false,
      channelId,
      countyCode: "US-CA-099",
    });
    expect(await page(100, "empty")).toEqual({
      page: 0,
      subscriptions: [],
      total: 0,
    });

    const expectPage = (
      removeId: string,
      options: unknown,
      previous: object,
      next: object,
      fields: unknown,
      footer: string,
    ) =>
      expect(lastEdit()).toMatchObject({
        components: [
          { components: [{ custom_id: removeId, options }] },
          { components: [previous, next] },
        ],
        embeds: [{ fields, footer: { text: footer } }],
      });

    await slash("subscription", "list");
    expect(lastEdit().components[0].components[0].options).toHaveLength(10);
    await component("subscription/list/nav/-1");
    expectPage(
      "subscription/list/remove/0",
      expect.arrayContaining([
        { label: "California — all counties", value: "US-CA" },
        { label: "Santa Clara, CA", value: "US-CA-085" },
      ]),
      { disabled: true },
      { custom_id: "subscription/list/nav/1", disabled: false },
      expect.arrayContaining([
        { name: "California", value: "• All counties\n• Santa Clara" },
        expect.objectContaining({ name: "North Carolina" }),
      ]),
      "1–10 of 11 subscriptions",
    );
    await component(`subscription/list/nav/${Number.MAX_SAFE_INTEGER}`);
    expectPage(
      "subscription/list/remove/1",
      [{ label: "US-OR-999", value: "US-OR-999" }],
      { custom_id: "subscription/list/nav/0", disabled: false },
      { disabled: true },
      [{ name: "Oregon", value: "• US-OR-999" }],
      "11 of 11 subscriptions",
    );
    await component("subscription/list/remove/1", "US-OR-999");
    expect(lastEdit()).toMatchObject({
      components: [
        { components: [{ custom_id: "subscription/list/remove/0" }] },
      ],
      embeds: [{ footer: { text: "10 subscriptions" } }],
    });
    await seedCounties(9, 19);
    expect(await page(Number.MAX_SAFE_INTEGER)).toEqual({
      page: 2,
      subscriptions: [{ countyCode: "US-NC-037", stateCode: "US-NC" }],
      total: 21,
    });
  });

  it("denies unauthorized subscription slash and component actions", async () => {
    await seedSubscription(db, { channelId });
    await slash("subscription", "list", undefined, false, "0");
    await component("subscription/list/remove/0", "US-CA-085", "0");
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
    expect((await page()).total).toBe(1);
  });

  it("adds allowed regions from local suggestions or typed codes", async () => {
    const add = (value?: string) =>
      slash("subscription", "add", value, false, "8", "US-CA, US-NC");
    const choices = (query: string, permissions?: string) =>
      regionChoices("add", query, "US-CA, US-NC", permissions);
    const california = { name: "California — all counties", value: "US-CA" };
    const carolina = { name: "North Carolina — all counties", value: "US-NC" };
    const county = { name: "Santa Clara, CA", value: "US-CA-085" };
    expect(await choices("")).toEqual([california, carolina]);
    const counties = await choices("Santa Clara County CA");
    const states = await choices("north carolina");
    expect(counties).toEqual([county]);
    expect(states[0]).toEqual(carolina);
    const broad = await choices("california");
    expect(broad).toHaveLength(25);
    expect(broad[0]).toEqual(california);
    expect(await choices("allegheny pa")).toEqual([]);
    expect(await choices("santa clara ca", "0")).toEqual([]);

    await add(counties[0]?.value);
    await add(states[0]?.value);
    expect(lastEdit().content).toBe(
      "Subscribed to eBird observations for North Carolina — all counties (US-NC).",
    );
    await add(" us-nc-109 ");
    expect(lastEdit().content).toBe(
      "Subscribed to eBird observations for Lincoln, NC (US-NC-109).",
    );
    await add(" us-pa-003 ");
    expect(lastEdit().content).toBe(
      "Subscriptions in US-PA are disabled on this ScrubJay deployment.",
    );
    expect((await page()).subscriptions).toEqual([
      { countyCode: "US-CA-085", stateCode: "US-CA" },
      { countyCode: "*", stateCode: "US-NC" },
      { countyCode: "US-NC-109", stateCode: "US-NC" },
    ]);
  });

  it("suggests only this channel's active subscriptions for removal", async () => {
    expect(subscriptionDefinition).toMatchObject({
      default_member_permissions: "8",
      options: expect.arrayContaining(
        ["add", "remove"].map((name) =>
          expect.objectContaining({
            name,
            options: [
              expect.objectContaining({ autocomplete: true, name: "region" }),
            ],
          }),
        ),
      ),
    });
    for (const row of [
      { countyCode: "US-CA-085" },
      { countyCode: "*", stateCode: "US-PA" },
      { countyCode: "CA-ON-123", stateCode: "CA-ON" },
      { channelId: "another-channel", countyCode: "US-CA-001" },
      { active: false, countyCode: "US-CA-037" },
    ])
      await seedSubscription(db, { channelId, ...row });

    const remove = (value: string) =>
      slash("subscription", "remove", value, false, "8", "US-CA");
    const choices = (query: string, permissions?: string) =>
      regionChoices("remove", query, "US-CA", permissions);
    const santaClara = { name: "Santa Clara, CA", value: "US-CA-085" };
    const pennsylvania = {
      name: "Pennsylvania — all counties",
      value: "US-PA",
    };
    expect(await choices("")).toEqual([
      { name: "CA-ON-123", value: "CA-ON-123" },
      pennsylvania,
      santaClara,
    ]);
    expect(await choices("santa cl")).toEqual([santaClara]);
    expect(await choices("pen")).toEqual([pennsylvania]);

    await remove(pennsylvania.value);
    expect(lastEdit().content).toBe(
      "Unsubscribed from eBird observations for Pennsylvania — all counties.",
    );
    expect(await choices("pen")).toEqual([]);
    await remove(" ca-on-123 ");
    expect(await choices("")).toEqual([santaClara]);
  });

  it("defers ephemeral commands and component updates, and edits validation errors in place", async () => {
    await slash("subscription", "add", "US");
    expect(acknowledgements.mock.calls[0]?.[2]).toMatchObject({
      params: { with_response: true },
      payload: { data: { flags: 64 }, type: 5 },
    });
    expect(lastEdit().content).toBe("Invalid region code: US");
    expect(acknowledgements).toHaveBeenCalledBefore(edits);

    await seedSubscription(db, { channelId });
    await component("subscription/list/remove/0", "US-CA-085");
    expect(lastAck()).toEqual({ type: 6 });
    expect(lastEdit()).toMatchObject({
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

    const taxa = [
      flycatcher,
      { ...flycatcher, commonName: "Northern Cardinal", speciesCode: "norcar" },
      { ...flycatcher, commonName: "Shared Name", speciesCode: "sharednew" },
    ];
    await runDatabase(replaceTaxonomy(taxa, new Date()));
    await runDatabase(replaceTaxonomy(taxa, new Date()));
    await expect(
      runDatabase(replaceTaxonomy([flycatcher, flycatcher], new Date())),
    ).rejects.toThrow();
    expect(await rows("select count(*)::int from ebird_taxonomy")).toEqual([
      { count: 3 },
    ]);

    expect(
      await rows(
        "select common_name, species_code from filtered_species order by common_name",
      ),
    ).toEqual([
      { common_name: "Northern Cardinal", species_code: "norcar" },
      { common_name: "Shared Name", species_code: null },
      { common_name: "Unknown Name", species_code: null },
    ]);
  });

  it("filters the selected taxon across name changes and resumes without replaying history", async () => {
    await seedSubscription(db, { channelId });
    await seedLocation(db);
    const whistling = {
      comName: "Previous checklist name",
      speciesCode: "tunswa1",
    };
    await seedObservation(db, { ...whistling, subId: "whistling" });

    const filter = (action: string, value?: string) =>
      slash("filter", action, value);
    await slash("filter", "add", "tunswa1", false, "0");
    expect(await pendingIds()).toEqual(["whistling"]);

    const label = "Tundra Swan (Whistling) (tunswa1)";
    await slash("filter", "add", "Cygnus columbianus", true);
    expect(lastAck().data.choices).toEqual([
      { name: `${label} · Subspecies`, value: "tunswa1" },
    ]);
    await filter("add", "tunswa1");
    expect(lastEdit().content).toBe(
      `Now filtering alerts for ${label} in this channel.`,
    );
    await seedObservation(db, {
      comName: "Tundra Swan",
      speciesCode: "tunswa",
      subId: "parent",
    });
    await seedObservation(db, {
      comName: "Tundra Swan (Bewick's)",
      speciesCode: "bewswa1",
      subId: "sibling",
    });
    await slash("filter", "add", "bewswa1", true);
    expect(lastAck().data.choices).toEqual([
      { name: "Tundra Swan (Bewick's) (bewswa1)", value: "bewswa1" },
    ]);
    expect(await pendingIds()).toEqual(["parent", "sibling"]);

    await filter("list");
    expect(lastEdit().embeds[0].footer.text).toBe(
      "1 filter · Use /filter remove",
    );
    await seedFilter(db, { channelId, commonName: "Old Name" });
    await seedFilter(db, {
      channelId,
      commonName: flycatcher.commonName,
      speciesCode: flycatcher.speciesCode,
    });
    await seedFilter(db, {
      channelId: "other-channel",
      commonName: "Northern Cardinal",
    });
    await filter("list");
    expect(lastEdit()).toMatchObject({
      components: [],
      embeds: [
        {
          description:
            "• Old Name · Legacy name filter\n• Tundra Swan (Whistling) · Subspecies\n• Vermilion Flycatcher",
          footer: { text: "3 filters · Use /filter remove" },
          title: "Channel filters",
        },
      ],
    });
    await slash("filter", "remove", "", true);
    expect(lastAck().data.choices).toEqual(
      [
        "Old Name",
        `${label} · Subspecies`,
        "Vermilion Flycatcher (verfly)",
      ].map((name) => ({
        name,
        value: expect.stringMatching(/^filter:\d+$/),
      })),
    );
    await filter("remove", "tunswa1");
    expect(lastEdit().content).toBe(
      `Resumed alerts for ${label} in this channel.`,
    );
    await seedObservation(db, { ...whistling, subId: "new" });
    expect(await pendingIds()).toEqual(["new", "parent", "sibling"]);
  });

  it("paginates the private filter list and clamps stale page requests", async () => {
    for (let n = 1; n <= 11; n += 1) {
      await seedFilter(db, {
        channelId,
        commonName: `Species ${String(n).padStart(2, "0")}`,
        speciesCode: `code${n}`,
      });
    }
    await slash("filter", "list");
    expect(lastEdit()).toMatchObject({
      components: [{ components: [{ disabled: true }, { disabled: false }] }],
      embeds: [{ footer: { text: "1–10 of 11 · Use /filter remove" } }],
    });
    await component("filter/list/nav/99");
    expect(lastEdit()).toMatchObject({
      components: [{ components: [{ disabled: false }, { disabled: true }] }],
      embeds: [
        {
          description: "• Species 11",
          footer: { text: "11 of 11 · Use /filter remove" },
        },
      ],
    });
  });

  it("adds a thumbs-down filter only when the threshold is met and is idempotent", async () => {
    const filters = () =>
      rows("select common_name from filtered_species where channel_id = $1", [
        channelId,
      ]);

    await vote(3);
    expect(getMessage).not.toHaveBeenCalled();
    await seedSubscription(db, { channelId });
    await seedLocation(db);
    await seedObservation(db);
    getMessage.mockReturnValueOnce(alertMessage("another-bot"));
    await vote(3);
    expect(await filters()).toEqual([]);
    await vote(4);
    expect(await filters()).toEqual([]);
    await vote(3);
    await vote(3);
    expect(await filters()).toEqual([{ common_name: "Vermilion Flycatcher" }]);
    await slash("filter", "add", "verfly");
    expect(lastEdit().content).toBe(
      "This channel already filters alerts for Vermilion Flycatcher (verfly).",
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
    getMessage.mockReturnValueOnce(alertMessage("bot-id", footer));
    await vote(3, catalog);
    const filters = await rows(
      "select species_code from filtered_species where channel_id = $1",
      [channelId],
    );
    expect(filters).toEqual(expected ? [{ species_code: expected }] : []);
  });
});
