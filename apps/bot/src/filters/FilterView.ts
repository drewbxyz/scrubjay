import { Discord } from "dfx";

const PAGE_SIZE = 10;
const COMPONENT = Discord.MessageComponentTypes;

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
  species: readonly T[],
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
    return query.every((word) => searchable.includes(word)) ? 2 : 3;
  };
  return species
    .map((entry) => ({ entry, rank: match(entry) }))
    .filter(({ rank }) => rank < 3)
    .sort((a, b) => a.rank - b.rank)
    .slice(0, 25)
    .map(({ entry }) => ({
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
  const range =
    entries.length === 1
      ? String(start + 1)
      : `${start + 1}–${start + entries.length}`;
  const counts = new Map<string, number>();
  for (const { commonName } of filters) {
    counts.set(commonName, (counts.get(commonName) ?? 0) + 1);
  }

  return {
    components: last
      ? [
          {
            components: [
              {
                custom_id: `filter/list/nav/${page - 1}`,
                disabled: page === 0,
                label: "Previous",
                style: Discord.ButtonStyleTypes.SECONDARY,
                type: COMPONENT.BUTTON,
              },
              {
                custom_id: `filter/list/nav/${page + 1}`,
                disabled: page === last,
                label: "Next",
                style: Discord.ButtonStyleTypes.SECONDARY,
                type: COMPONENT.BUTTON,
              },
            ],
            type: COMPONENT.ACTION_ROW,
          },
        ]
      : [],
    embeds: [
      {
        color: 0x4a90d9,
        description: entries.length
          ? entries
              .map((entry) => {
                const name = escapeName(
                  (counts.get(entry.commonName) ?? 0) > 1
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
                ? `${range} of ${total} · Use /filter remove`
                : `${total} ${total === 1 ? "filter" : "filters"} · Use /filter remove`,
            }
          : undefined,
        title: "Channel filters",
      },
    ],
  };
}
