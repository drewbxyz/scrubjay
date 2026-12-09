import { Discord, type DiscordREST, Ix } from "dfx";
import { Effect, Layer } from "effect";
import type { Database } from "../db/Database.js";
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

const FILTER_PAGE = /^filter\/list\/nav\/(-?\d+)$/;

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

const definition = managementCommand(
  "filter",
  "Manage species filters for this channel",
  "species",
  "Search the eBird taxonomy by name or code, including subspecies",
  {
    add: "Filter future alerts for a species or subspecies in this channel",
    list: "List this channel’s species filters",
    remove: "Resume alerts for a filtered species",
  },
);

const handleCommand = Effect.gen(function* () {
  const interaction = yield* Ix.Interaction;
  if (
    interaction.type !== Discord.InteractionTypes.APPLICATION_COMMAND ||
    interaction.data.type !== Discord.ApplicationCommandType.CHAT
  )
    return yield* new UnsupportedInteraction();
  const options = managementOptions(interaction.data, "species");
  if (!options) return yield* new UnsupportedInteraction();
  const name = `filter ${options.action}`;
  const channelId = interaction.channel?.id;
  if (!hasAdministrator(interaction) || !channelId)
    return nameOperation(name, permissionDenied("filters"));
  const response = yield* deferredReply(
    filterResponse(
      channelId,
      options.action,
      options.input?.value.trim() ?? "",
    ),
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
  const options = managementOptions(interaction.data, "species");
  if (!options?.input?.focused || options.action === "list")
    return yield* new UnsupportedInteraction();
  const channelId = interaction.channel?.id;
  if (!hasAdministrator(interaction) || !channelId)
    return autocompleteReply([]);
  const {
    action,
    input: { value },
  } = options;
  if (action === "remove")
    return autocompleteReply(
      suggestSpecies(
        value,
        yield* channelFilters(channelId),
        ({ id }) => `filter:${id}`,
      ),
    );
  const taxonomy = yield* Taxonomy;
  const catalog = taxonomy.entries();
  const code = ({ speciesCode }: { speciesCode: string }) => speciesCode;
  if (value.trim()) {
    const matches = suggestSpecies(value, catalog.values(), code);
    if (matches.length) return autocompleteReply(matches);
  }
  const recent = yield* recentChannelSpecies(channelId);
  recent.sort((a, b) => b.observedAt.getTime() - a.observedAt.getTime());
  return autocompleteReply(
    suggestSpecies(
      value,
      recent.map((entry) => catalog.get(entry.speciesCode) ?? entry),
      code,
    ),
  );
});

const handleComponent = Effect.gen(function* () {
  const interaction = yield* Ix.Interaction;
  if (
    interaction.type !== Discord.InteractionTypes.MESSAGE_COMPONENT ||
    interaction.data.component_type !== Discord.MessageComponentTypes.BUTTON
  )
    return yield* new UnsupportedInteraction();
  const name = "onFilterListNav";
  if (!hasAdministrator(interaction))
    return nameOperation(name, permissionDenied("filters"));
  const requested = Number(FILTER_PAGE.exec(interaction.data.custom_id)?.[1]);
  const page = Number.isSafeInteger(requested) ? requested : 0;
  const response = yield* deferredReply(
    Effect.map(channelFilters(interaction.channel.id), (filters) =>
      filterListView(filters, page),
    ),
    true,
  );
  return nameOperation(name, response);
});

export const filterInteractions = Effect.gen(function* () {
  const context = yield* Effect.context<Database | Taxonomy | DiscordREST>();

  return Ix.builder
    .add(Ix.global(definition, Effect.provide(handleCommand, context)))
    .add(
      Ix.autocomplete(
        Ix.option("filter", "species"),
        Effect.provide(handleAutocomplete, context),
      ),
    )
    .add(
      Ix.messageComponent(
        Ix.idRegex(FILTER_PAGE),
        Effect.provide(handleComponent, context),
      ),
    );
});

export const FilterCommandLive = Layer.effectDiscard(
  filterInteractions.pipe(Effect.flatMap(registerInteractions)),
);
