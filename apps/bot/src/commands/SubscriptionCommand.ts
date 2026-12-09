import { Discord, type DiscordREST, Ix } from "dfx";
import { Effect, Layer } from "effect";
import type { Database } from "../db/Database.js";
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
  subscribe,
  subscriptionPage,
  unsubscribe,
} from "../subscriptions/Subscriptions.js";
import {
  autocompleteReply,
  deferredReply,
  nameOperation,
  registerInteractions,
} from "./InteractionResponse.js";
import {
  hasAdministrator,
  managementCommand,
  managementOptions,
  permissionDenied,
  UnsupportedInteraction,
} from "./ManagementCommand.js";

const PAGE_COMPONENT = /^subscription\/list\/(nav|remove)\/(-?\d+)$/;
const COMPONENT = Discord.MessageComponentTypes;

export const subscriptionDefinition = managementCommand(
  "subscription",
  "Manage ScrubJay subscriptions for a channel",
  "region",
  "County or state name, or an eBird region code",
  {
    add: "Add a ScrubJay subscription to the channel",
    list: "List active ScrubJay subscriptions for the channel",
    remove: "Remove a ScrubJay subscription from the channel",
  },
);

const handleCommand = Effect.gen(function* () {
  const interaction = yield* Ix.Interaction;
  if (
    interaction.type !== Discord.InteractionTypes.APPLICATION_COMMAND ||
    interaction.data.type !== Discord.ApplicationCommandType.CHAT
  )
    return yield* new UnsupportedInteraction();
  const options = managementOptions(interaction.data, "region");
  if (!options) return yield* new UnsupportedInteraction();
  const { action, input } = options;
  const name = `subscription ${action}`;
  const channelId = interaction.channel?.id;
  if (!hasAdministrator(interaction) || !channelId)
    return nameOperation(name, permissionDenied("subscriptions"));

  const response = yield* deferredReply(
    Effect.gen(function* () {
      if (action === "list")
        return subscriptionListView(yield* subscriptionPage(channelId, 0));

      const value = input?.value;
      if (value === undefined)
        return yield* new InvalidRegionError({ regionCode: "" });
      const label = subscriptionRegionLabel(value);
      if (action === "add") {
        const created = yield* subscribe(channelId, value);
        const code = value.trim().toUpperCase();
        const displayRegion = label === code ? code : `${label} (${code})`;
        return {
          content: created
            ? `Subscribed to eBird observations for ${displayRegion}.`
            : `You are already subscribed to eBird observations for ${displayRegion}.`,
        };
      }

      const deleted = yield* unsubscribe(channelId, value);
      return {
        content: deleted
          ? `Unsubscribed from eBird observations for ${label}.`
          : `This channel has no subscription for ${label}.`,
      };
    }),
  );
  return nameOperation(name, response);
});

const handleAutocomplete = Effect.gen(function* () {
  const interaction = yield* Ix.Interaction;
  if (
    interaction.type !==
    Discord.InteractionTypes.APPLICATION_COMMAND_AUTOCOMPLETE
  )
    return yield* new UnsupportedInteraction();
  const options = managementOptions(interaction.data, "region");
  if (!options?.input?.focused || options.action === "list")
    return yield* new UnsupportedInteraction();
  if (!hasAdministrator(interaction)) return autocompleteReply([]);
  const { action, input } = options;
  if (action === "add")
    return autocompleteReply(
      suggestSubscriptionRegions(input.value, yield* isAllowedEBirdState),
    );
  const channelId = interaction.channel?.id;
  return autocompleteReply(
    channelId
      ? suggestRemovalRegions(
          input.value,
          yield* activeSubscriptionRegionCodes(channelId),
        )
      : [],
  );
});

const handleComponent = Effect.gen(function* () {
  const interaction = yield* Ix.Interaction;
  if (interaction.type !== Discord.InteractionTypes.MESSAGE_COMPONENT)
    return yield* new UnsupportedInteraction();
  const { data } = interaction;
  const match = PAGE_COMPONENT.exec(data.custom_id);
  const operation = match?.[1];
  if (
    (operation !== "nav" || data.component_type !== COMPONENT.BUTTON) &&
    (operation !== "remove" || data.component_type !== COMPONENT.STRING_SELECT)
  )
    return yield* new UnsupportedInteraction();
  const name =
    operation === "nav" ? "onSubscriptionListNav" : "onSubscriptionListRemove";
  if (!hasAdministrator(interaction))
    return nameOperation(name, permissionDenied("subscriptions"));

  const requested = Number(match?.[2]);
  const page = Number.isSafeInteger(requested) ? requested : 0;
  const response = yield* deferredReply(
    Effect.gen(function* () {
      if (
        data.component_type === COMPONENT.STRING_SELECT &&
        data.values[0] !== undefined
      )
        yield* unsubscribe(interaction.channel.id, data.values[0]);
      return subscriptionListView(
        yield* subscriptionPage(interaction.channel.id, page),
      );
    }),
    true,
  );
  return nameOperation(name, response);
});

export const subscriptionInteractions = Effect.gen(function* () {
  const context = yield* Effect.context<Database | DiscordREST>();

  return Ix.builder
    .add(
      Ix.global(subscriptionDefinition, Effect.provide(handleCommand, context)),
    )
    .add(
      Ix.autocomplete(
        Ix.option("subscription", "region"),
        Effect.provide(handleAutocomplete, context),
      ),
    )
    .add(
      Ix.messageComponent(
        Ix.idRegex(PAGE_COMPONENT),
        Effect.provide(handleComponent, context),
      ),
    );
});

export const SubscriptionCommandLive = Layer.effectDiscard(
  subscriptionInteractions.pipe(Effect.flatMap(registerInteractions)),
);
