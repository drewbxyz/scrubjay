import type { Discord } from "dfx";
import { rankedChoices } from "../commands/Autocomplete.js";
import { listNavigation } from "../commands/ListNavigation.js";

import { PAGE_SIZE, pageRange } from "../Pagination.js";

type Species = {
  category?: string | undefined;
  commonName: string;
  scientificName?: string;
  speciesCode: string | null;
};

export const speciesLabel = ({ commonName, speciesCode }: Species) =>
  speciesCode ? `${commonName} (${speciesCode})` : commonName;

export function suggestSpecies<T extends Species>(
  input: string,
  species: Iterable<T>,
  value: (species: T) => string,
) {
  const normalize = (text: string) =>
    text.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "");
  const query = normalize(input.trim()).split(/\s+/).filter(Boolean);
  const match = (entry: T) => {
    const name = normalize(entry.commonName);
    const scientific = normalize(entry.scientificName ?? "");
    const code = entry.speciesCode ?? "";
    if (query.length === 0 || (code === query[0] && query.length === 1))
      return 0;
    if (
      name.startsWith(query.join(" ")) ||
      scientific.startsWith(query.join(" "))
    )
      return 1;
    const searchable = `${name} ${scientific} ${code}`;
    return query.every((word) => searchable.includes(word)) ? 2 : undefined;
  };
  return rankedChoices(species, match).map((entry) => ({
    name: `${speciesLabel(entry)}${entry.category === "issf" ? " · Subspecies" : ""}`.slice(
      0,
      100,
    ),
    value: value(entry),
  }));
}

function escapeName(name: string) {
  return name.replace(/[\\`*_~|[\]<>]/g, "\\$&");
}

export function filterListView(
  filters: readonly Species[],
  requested: number,
): Discord.IncomingWebhookUpdateRequestPartial {
  const total = filters.length;
  const last = Math.max(0, Math.ceil(total / PAGE_SIZE) - 1);
  const page = Math.min(Math.max(0, requested), last);
  const start = page * PAGE_SIZE;
  const entries = filters.slice(start, start + PAGE_SIZE);
  const byName = Map.groupBy(filters, ({ commonName }) => commonName);

  return {
    components: listNavigation("filter", page, last),
    embeds: [
      {
        color: 0x4a90d9,
        description: entries.length
          ? entries
              .map((entry) => {
                const name = escapeName(
                  (byName.get(entry.commonName)?.length ?? 0) > 1
                    ? speciesLabel(entry)
                    : entry.commonName,
                );
                return entry.speciesCode
                  ? `• ${name}${entry.category === "issf" ? " · Subspecies" : ""}`
                  : `• ${name} · Legacy name filter`;
              })
              .join("\n")
          : "This channel has no filters. Use `/filter add` to hide future alerts for a species or subspecies.",
        footer: total
          ? {
              text: last
                ? `${pageRange(page, entries.length)} of ${total} · Use /filter remove`
                : `${total} ${total === 1 ? "filter" : "filters"} · Use /filter remove`,
            }
          : undefined,
        title: "Channel filters",
      },
    ],
  };
}
