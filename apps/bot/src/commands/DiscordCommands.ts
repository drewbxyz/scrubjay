import { Discord, DiscordREST, Perms } from "dfx";
import { Cause, Clock, Effect, Option } from "effect";
import { isAllowedEBirdState } from "../ebird/AllowedStates.js";
import {
  addChannelFilter,
  channelFilters,
  findFilterSpecies,
  recentChannelSpecies,
  removeChannelFilter,
} from "../filters/Filters.js";
import {
  filterListView,
  speciesLabel,
  suggestSpecies,
} from "../filters/FilterView.js";
import { Taxonomy } from "../filters/Taxonomy.js";
import {
  subscriptionRegionLabel,
  suggestRemovalRegions,
  suggestSubscriptionRegions,
} from "../subscriptions/RegionCatalog.js";
import { subscriptionListView } from "../subscriptions/SubscriptionListView.js";
import {
  activeSubscriptionRegionCodes,
  InvalidRegionError,
  RegionNotAllowedError,
  subscribe,
  subscriptionPage,
  unsubscribe,
} from "../subscriptions/Subscriptions.js";
import { withCommandTelemetry } from "../Telemetry.js";

const CALLBACK = Discord.InteractionCallbackTypes;
const INTERACTION = Discord.InteractionTypes;
const OPTION = Discord.ApplicationCommandOptionType;
const COMPONENT = Discord.MessageComponentTypes;
const ADMINISTRATOR = Discord.Permissions.Administrator;
const permissionDenied = (isFilter: boolean) =>
  reply(
    `You need the Administrator permission to manage ${isFilter ? "filters" : "subscriptions"}.`,
    true,
  );
const GENERIC_ERROR = "Something went wrong running that command.";
const MENTIONS = { parse: [] };

const managementCommand = (
  name: string,
  description: string,
  input: string,
  inputDescription: string,
  actions: Record<"add" | "remove" | "list", string>,
) => ({
  contexts: [Discord.InteractionContextType.GUILD],
  // Discord expects a decimal string, but dfx types this field as a number.
  default_member_permissions: ADMINISTRATOR.toString() as unknown as number,
  description,
  name,
  options: (["add", "remove", "list"] as const).map((name) => ({
    description: actions[name],
    name,
    ...(name === "list"
      ? {}
      : {
          options: [
            {
              autocomplete: true,
              description: inputDescription,
              name: input,
              required: true,
              type: OPTION.STRING,
            },
          ],
        }),
    type: OPTION.SUB_COMMAND,
  })),
  type: Discord.ApplicationCommandType.CHAT,
});

const builtInCommands = [
  {
    description: "Responds with latency",
    name: "ping",
    type: Discord.ApplicationCommandType.CHAT,
  },
  managementCommand(
    "subscription",
    "Manage ScrubJay subscriptions for a channel",
    "region",
    "County or state name, or an eBird region code",
    {
      add: "Add a ScrubJay subscription to the channel",
      list: "List active ScrubJay subscriptions for the channel",
      remove: "Remove a ScrubJay subscription from the channel",
    },
  ),
  managementCommand(
    "filter",
    "Manage species filters for this channel",
    "species",
    "Search the eBird taxonomy by name or code, including subspecies",
    {
      add: "Filter future alerts for a species or subspecies in this channel",
      list: "List this channel’s species filters",
      remove: "Resume alerts for a filtered species",
    },
  ),
] satisfies Discord.ApplicationCommandCreateRequest[];

const hasAdministrator = (interaction: Discord.APIInteraction) =>
  "guild_id" in interaction &&
  Boolean(interaction.guild_id) &&
  "member" in interaction &&
  Perms.has(ADMINISTRATOR)(interaction.member?.permissions ?? "0");

const defer = {
  data: { flags: Discord.MessageFlags.Ephemeral },
  type: CALLBACK.DEFERRED_CHANNEL_MESSAGE_WITH_SOURCE,
};

const reply = (content: string, ephemeral: boolean) => ({
  data: {
    allowed_mentions: MENTIONS,
    content,
    ...(ephemeral ? { flags: Discord.MessageFlags.Ephemeral } : {}),
  },
  type: CALLBACK.CHANNEL_MESSAGE_WITH_SOURCE,
});

const run = <E, R>(
  interaction: Discord.APIInteraction,
  name: string,
  handle: (response: {
    ack: (
      payload: Discord.CreateInteractionResponseRequest,
    ) => ReturnType<Discord.DiscordRest["createInteractionResponse"]>;
    edit: (
      payload: Discord.IncomingWebhookUpdateRequestPartial,
    ) => ReturnType<Discord.DiscordRest["updateOriginalWebhookMessage"]>;
  }) => Effect.Effect<unknown, E, R>,
) =>
  Effect.gen(function* () {
    const rest = yield* DiscordREST;
    let acknowledged = false;
    const ack = (payload: Discord.CreateInteractionResponseRequest) =>
      rest
        .createInteractionResponse(interaction.id, interaction.token, {
          // dfx decodes successful callbacks as JSON. Discord otherwise returns 204.
          params: { with_response: true },
          payload,
        })
        .pipe(
          Effect.tap(() =>
            Effect.sync(() => {
              acknowledged = true;
            }),
          ),
        );
    const edit = (payload: Discord.IncomingWebhookUpdateRequestPartial) =>
      rest.updateOriginalWebhookMessage(
        interaction.application_id,
        interaction.token,
        {
          payload: { allowed_mentions: MENTIONS, ...payload },
        },
      );

    yield* Effect.suspend(() => handle({ ack, edit })).pipe(
      withCommandTelemetry(name),
      Effect.catchCause((cause) =>
        Effect.gen(function* () {
          if (Cause.hasInterruptsOnly(cause)) return yield* Effect.interrupt;
          yield* Effect.logError("Discord command failed", cause);
          const error = Option.getOrUndefined(Cause.findErrorOption(cause));
          const content =
            error instanceof InvalidRegionError ||
            error instanceof RegionNotAllowedError
              ? error.message
              : GENERIC_ERROR;
          const response = acknowledged
            ? edit({ components: [], content, embeds: [] }).pipe(Effect.asVoid)
            : ack(reply(content, true)).pipe(Effect.asVoid);
          yield* response.pipe(
            Effect.catch((failure) =>
              Effect.logError("Failed to send command error reply", failure),
            ),
          );
        }),
      ),
    );
  });

const PAGE_COMPONENT = /^subscription\/list\/(nav|remove)\/(-?\d+)$/;
const FILTER_PAGE = /^filter\/list\/nav\/(-?\d+)$/;
const DISCORD_EPOCH = 1_420_070_400_000;

const filterResponse = Effect.fnUntraced(function* (
  channelId: string,
  action: string,
  value: string,
) {
  if (action === "list")
    return filterListView(yield* channelFilters(channelId), 0);
  if (action === "add") {
    const species = yield* findFilterSpecies(value);
    if (!species) {
      return {
        content:
          "Choose a bird from the suggestions or enter its eBird taxon code.",
      };
    }
    const added = yield* addChannelFilter(channelId, species);
    return {
      content: added
        ? `Now filtering alerts for ${speciesLabel(species)} in this channel.`
        : `This channel already filters alerts for ${speciesLabel(species)}.`,
    };
  }

  const filters = yield* channelFilters(channelId);
  const selected = filters.find(({ id }) => value === `filter:${id}`);
  const query = value.toLowerCase();
  const codeMatch = filters.find(({ speciesCode }) => speciesCode === query);
  const nameMatches = filters.filter(
    ({ commonName }) => commonName.toLowerCase() === query,
  );
  const filter =
    selected ??
    codeMatch ??
    (nameMatches.length === 1 ? nameMatches[0] : undefined);
  if (!filter || !(yield* removeChannelFilter(channelId, filter))) {
    return {
      content:
        "Choose one of this channel’s existing filters from the suggestions.",
    };
  }
  return {
    content: `Resumed alerts for ${speciesLabel(filter)} in this channel.`,
  };
});

function managementOptions(
  data:
    | Discord.APIChatInputApplicationCommandInteractionData
    | Discord.APIApplicationCommandAutocompleteInteraction["data"],
  autocomplete = false,
) {
  const isFilter = data.name === "filter";
  if (!isFilter && data.name !== "subscription") return;
  const sub = data.options
    ?.filter((option) => option.type === OPTION.SUB_COMMAND)
    .find((option) => !autocomplete || ["add", "remove"].includes(option.name));
  if (!sub || !["add", "remove", "list"].includes(sub.name)) return;
  const inputName = isFilter ? "species" : "region";
  const input = sub.options
    ?.filter((option) => option.type === OPTION.STRING)
    .find((option) => option.name === inputName);
  return { action: sub.name, input, isFilter };
}

const handleSlashCommand = (
  interaction: Discord.APIApplicationCommandInteraction,
) => {
  const { data } = interaction;
  if (data.type !== Discord.ApplicationCommandType.CHAT) return Effect.void;

  if (data.name === "ping") {
    return run(interaction, "ping", ({ ack }) =>
      Effect.gen(function* () {
        const created = Number(BigInt(interaction.id) >> 22n) + DISCORD_EPOCH;
        const latency = (yield* Clock.currentTimeMillis) - created;
        yield* ack(
          reply(
            latency < 0
              ? `Something weird happened... latency was ${latency}ms`
              : `Pong! Latency: ${latency}ms`,
            false,
          ),
        );
      }),
    );
  }

  const command = managementOptions(data);
  if (!command) return Effect.void;
  const { action, isFilter, input } = command;
  return run(interaction, `${data.name} ${action}`, ({ ack, edit }) =>
    Effect.gen(function* () {
      const channelId = interaction.channel?.id;
      if (!hasAdministrator(interaction) || !channelId) {
        return yield* ack(permissionDenied(isFilter));
      }

      yield* ack(defer);
      const value = input?.value;
      if (isFilter)
        return yield* edit(
          yield* filterResponse(channelId, action, value?.trim() ?? ""),
        );
      if (action === "list")
        return yield* edit(
          subscriptionListView(yield* subscriptionPage(channelId, 0)),
        );
      if (value === undefined)
        return yield* Effect.fail(new InvalidRegionError({ regionCode: "" }));

      const label = subscriptionRegionLabel(value);
      if (action === "add") {
        const created = yield* subscribe(channelId, value);
        const code = value.trim().toUpperCase();
        const displayRegion = label === code ? code : `${label} (${code})`;
        return yield* edit({
          content: created
            ? `Subscribed to eBird observations for ${displayRegion}.`
            : `You are already subscribed to eBird observations for ${displayRegion}.`,
        });
      }

      const deleted = yield* unsubscribe(channelId, value);
      return yield* edit({
        content: deleted
          ? `Unsubscribed from eBird observations for ${label}.`
          : `This channel has no subscription for ${label}.`,
      });
    }),
  );
};

const handleComponent = (
  interaction: Discord.APIMessageComponentInteraction,
) => {
  const { data } = interaction;
  const filterPage = FILTER_PAGE.exec(data.custom_id);
  const match = PAGE_COMPONENT.exec(data.custom_id);
  const isFilter = Boolean(filterPage);
  const operation = isFilter ? "nav" : match?.[1];
  if (
    (operation !== "nav" || data.component_type !== COMPONENT.BUTTON) &&
    (operation !== "remove" || data.component_type !== COMPONENT.STRING_SELECT)
  )
    return Effect.void;

  const requested = Number(filterPage?.[1] ?? match?.[2]);
  const page = Number.isSafeInteger(requested) ? requested : 0;
  const name = isFilter
    ? "onFilterListNav"
    : operation === "nav"
      ? "onSubscriptionListNav"
      : "onSubscriptionListRemove";

  return run(interaction, name, ({ ack, edit }) =>
    Effect.gen(function* () {
      if (!hasAdministrator(interaction)) {
        return yield* ack(permissionDenied(isFilter));
      }

      yield* ack({ type: CALLBACK.DEFERRED_UPDATE_MESSAGE });
      if (isFilter)
        return yield* edit(
          filterListView(yield* channelFilters(interaction.channel.id), page),
        );
      if (
        data.component_type === COMPONENT.STRING_SELECT &&
        data.values[0] !== undefined
      ) {
        yield* unsubscribe(interaction.channel.id, data.values[0]);
      }
      const result = yield* subscriptionPage(interaction.channel.id, page);
      return yield* edit(subscriptionListView(result));
    }),
  );
};

const autocompleteChoices = Effect.fnUntraced(function* (
  isFilter: boolean,
  action: string,
  input: string,
  channelId?: string,
) {
  if (!isFilter && action === "add")
    return suggestSubscriptionRegions(input, yield* isAllowedEBirdState);
  if (!channelId) return [];
  if (!isFilter)
    return suggestRemovalRegions(
      input,
      yield* activeSubscriptionRegionCodes(channelId),
    );
  if (action === "remove")
    return suggestSpecies(
      input,
      yield* channelFilters(channelId),
      ({ id }) => `filter:${id}`,
    );

  const taxonomy = yield* Taxonomy;
  const catalog = taxonomy.entries();
  const code = ({ speciesCode }: { speciesCode: string }) => speciesCode;
  if (input.trim()) {
    const matches = suggestSpecies(input, catalog.values(), code);
    if (matches.length) return matches;
  }
  const recent = yield* recentChannelSpecies(channelId);
  recent.sort((a, b) => b.observedAt.getTime() - a.observedAt.getTime());
  return suggestSpecies(
    input,
    recent.map((entry) => catalog.get(entry.speciesCode) ?? entry),
    code,
  );
});

const handleAutocomplete = (
  interaction: Discord.APIApplicationCommandAutocompleteInteraction,
) => {
  const command = managementOptions(interaction.data, true);
  if (!command?.input?.focused) return Effect.void;
  const { action, isFilter, input } = command;

  return Effect.gen(function* () {
    const rest = yield* DiscordREST;
    const choices = hasAdministrator(interaction)
      ? yield* autocompleteChoices(
          isFilter,
          action,
          input.value,
          interaction.channel?.id,
        )
      : [];
    yield* rest.createInteractionResponse(interaction.id, interaction.token, {
      params: { with_response: true },
      payload: {
        data: { choices },
        type: CALLBACK.APPLICATION_COMMAND_AUTOCOMPLETE_RESULT,
      },
    });
  });
};

type SlashCommand = {
  definition: Discord.ApplicationCommandCreateRequest;
  handle: (
    interaction: Discord.APIApplicationCommandInteraction,
  ) => Effect.Effect<void, never, DiscordREST>;
};

export const supportCommand = (channelId: string): SlashCommand => ({
  definition: {
    description: "Get an invite to the ScrubJay support server",
    name: "support",
    type: Discord.ApplicationCommandType.CHAT,
  },
  handle: (interaction) =>
    run(interaction, "support", ({ ack, edit }) =>
      Effect.gen(function* () {
        yield* ack(defer);
        const rest = yield* DiscordREST;
        const invite = yield* rest.createChannelInvite(channelId, {
          max_age: 3600,
          max_uses: 1,
          unique: true,
        });
        const name = "guild" in invite ? invite.guild?.name?.trim() : undefined;
        const destination = name
          ? name.replaceAll(/[\\`*_~|<>[\]()]/g, "\\$&")
          : "the support server";
        yield* edit({
          content: `Join ${destination}: <https://discord.gg/${invite.code}>`,
        });
      }),
    ),
});

export const makeDiscordCommands = (
  extraCommands: readonly SlashCommand[] = [],
) => ({
  commands: [
    ...builtInCommands,
    ...extraCommands.map(({ definition }) => definition),
  ],
  handleInteraction: (interaction: Discord.APIInteraction) => {
    if (interaction.type === INTERACTION.APPLICATION_COMMAND_AUTOCOMPLETE)
      return handleAutocomplete(interaction);
    if (interaction.type === INTERACTION.APPLICATION_COMMAND) {
      if (interaction.data.type === Discord.ApplicationCommandType.CHAT) {
        const extra = extraCommands.find(
          ({ definition }) => definition.name === interaction.data.name,
        );
        if (extra) return extra.handle(interaction);
      }
      return handleSlashCommand(interaction);
    }
    if (interaction.type === INTERACTION.MESSAGE_COMPONENT)
      return handleComponent(interaction);
    return Effect.void;
  },
});
