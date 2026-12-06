import { Discord, DiscordREST, Perms } from "dfx";
import { Cause, Clock, Effect, Option } from "effect";
import { isAllowedEBirdState } from "../ebird/AllowedStates.js";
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
import { withCommandTelemetry } from "./CommandTelemetry.js";

const CALLBACK = Discord.InteractionCallbackTypes;
const INTERACTION = Discord.InteractionTypes;
const OPTION = Discord.ApplicationCommandOptionType;
const COMPONENT = Discord.MessageComponentTypes;
const ADMINISTRATOR = Discord.Permissions.Administrator;
const PERMISSION_DENIED =
  "You need the Administrator permission to manage subscriptions.";
const GENERIC_ERROR = "Something went wrong running that command.";
const MENTIONS = { parse: [] };

const regionOption = {
  autocomplete: true,
  description: "County or state name, or an eBird region code",
  name: "region",
  required: true,
  type: OPTION.STRING,
};

export const commands = [
  {
    description: "Responds with latency",
    name: "ping",
    type: Discord.ApplicationCommandType.CHAT,
  },
  {
    contexts: [Discord.InteractionContextType.GUILD],
    // Discord's wire format uses a decimal string for permission bitfields.
    // dfx generates this field as a number.
    default_member_permissions: ADMINISTRATOR.toString() as unknown as number,
    description: "Manage ScrubJay subscriptions for a channel",
    name: "subscription",
    options: [
      {
        description: "Add a ScrubJay subscription to the channel",
        name: "add",
        options: [regionOption],
        type: OPTION.SUB_COMMAND,
      },
      {
        description: "Remove a ScrubJay subscription from the channel",
        name: "remove",
        options: [regionOption],
        type: OPTION.SUB_COMMAND,
      },
      {
        description: "List active ScrubJay subscriptions for the channel",
        name: "list",
        type: OPTION.SUB_COMMAND,
      },
    ],
    type: Discord.ApplicationCommandType.CHAT,
  },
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
const DISCORD_EPOCH = 1_420_070_400_000;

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

  if (data.name !== "subscription") return Effect.void;
  const subcommand = data.options?.find(
    (option) => option.type === OPTION.SUB_COMMAND,
  );
  if (!subcommand || !["add", "remove", "list"].includes(subcommand.name)) {
    return Effect.void;
  }

  return run(interaction, `subscription ${subcommand.name}`, ({ ack, edit }) =>
    Effect.gen(function* () {
      const channelId = interaction.channel?.id;
      if (!hasAdministrator(interaction) || !channelId) {
        return yield* ack(reply(PERMISSION_DENIED, true));
      }

      yield* ack(defer);
      if (subcommand.name === "list") {
        const page = yield* subscriptionPage(channelId, 0);
        return yield* edit(subscriptionListView(page));
      }

      const region = subcommand.options?.find(
        (option) => option.name === "region" && option.type === OPTION.STRING,
      );
      if (!region || region.type !== OPTION.STRING) {
        return yield* Effect.fail(new InvalidRegionError({ regionCode: "" }));
      }

      const label = subscriptionRegionLabel(region.value);
      if (subcommand.name === "add") {
        const created = yield* subscribe(channelId, region.value);
        const code = region.value.trim().toUpperCase();
        const displayRegion = label === code ? code : `${label} (${code})`;
        return yield* edit({
          content: created
            ? `Subscribed to eBird observations for ${displayRegion}.`
            : `You are already subscribed to eBird observations for ${displayRegion}.`,
        });
      }

      const deleted = yield* unsubscribe(channelId, region.value);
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
  const match = PAGE_COMPONENT.exec(data.custom_id);
  const operation = match?.[1];
  if (
    (operation !== "nav" || data.component_type !== COMPONENT.BUTTON) &&
    (operation !== "remove" || data.component_type !== COMPONENT.STRING_SELECT)
  )
    return Effect.void;

  const selected =
    data.component_type === COMPONENT.STRING_SELECT
      ? data.values[0]
      : undefined;
  const requested = Number(match?.[2]);
  const page = Number.isSafeInteger(requested) ? requested : 0;
  const name =
    operation === "nav" ? "onSubscriptionListNav" : "onSubscriptionListRemove";

  return run(interaction, name, ({ ack, edit }) =>
    Effect.gen(function* () {
      if (!hasAdministrator(interaction)) {
        return yield* ack(reply(PERMISSION_DENIED, true));
      }

      yield* ack({ type: CALLBACK.DEFERRED_UPDATE_MESSAGE });
      if (selected !== undefined) {
        yield* unsubscribe(interaction.channel.id, selected);
      }
      const result = yield* subscriptionPage(interaction.channel.id, page);
      return yield* edit(subscriptionListView(result));
    }),
  );
};

const handleAutocomplete = (
  interaction: Discord.APIApplicationCommandAutocompleteInteraction,
) => {
  const { data } = interaction;
  if (data.name !== "subscription") return Effect.void;
  const subcommand = data.options.find(
    (option) =>
      (option.name === "add" || option.name === "remove") &&
      option.type === OPTION.SUB_COMMAND,
  );
  if (subcommand?.type !== OPTION.SUB_COMMAND) return Effect.void;
  const region = subcommand.options?.find(
    (option) => option.name === "region" && option.type === OPTION.STRING,
  );
  if (region?.type !== OPTION.STRING || !region.focused) return Effect.void;

  return Effect.gen(function* () {
    const rest = yield* DiscordREST;
    let choices: { name: string; value: string }[] = [];
    if (hasAdministrator(interaction)) {
      if (subcommand.name === "add") {
        const allowsState = yield* isAllowedEBirdState;
        choices = suggestSubscriptionRegions(region.value, allowsState);
      } else if (interaction.channel?.id) {
        const codes = yield* activeSubscriptionRegionCodes(
          interaction.channel.id,
        );
        choices = suggestRemovalRegions(region.value, codes);
      }
    }
    yield* rest.createInteractionResponse(interaction.id, interaction.token, {
      params: { with_response: true },
      payload: {
        data: { choices },
        type: CALLBACK.APPLICATION_COMMAND_AUTOCOMPLETE_RESULT,
      },
    });
  });
};

export const handleInteraction = (interaction: Discord.APIInteraction) => {
  if (interaction.type === INTERACTION.APPLICATION_COMMAND_AUTOCOMPLETE)
    return handleAutocomplete(interaction);
  if (interaction.type === INTERACTION.APPLICATION_COMMAND)
    return handleSlashCommand(interaction);
  if (interaction.type === INTERACTION.MESSAGE_COMPONENT)
    return handleComponent(interaction);
  return Effect.void;
};
