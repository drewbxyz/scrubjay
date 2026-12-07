import catalog from "@scrubjay/ebird/us-regions.json" with { type: "json" };
import { rankedChoices } from "../commands/Autocomplete.js";

const statewideLabel = (name: string) => `${name} — all counties`;
const normalize = (text: string) =>
  text
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();

const countyQuery = (input: string) =>
  normalize(input)
    .replace(/\bcounty\b/g, "")
    .replace(/ +/g, " ")
    .trim();

const regions = catalog.states
  .flatMap((state) => {
    const abbreviation = state.code.slice("US-".length);
    return [
      {
        label: statewideLabel(state.name),
        name: state.name,
        value: state.code,
      },
      ...Object.entries(state.counties).map(([code, name]) => ({
        label: `${name}, ${abbreviation}`,
        name,
        value: code,
      })),
    ].map(({ label, name, value }) => ({
      choice: { name: label, value },
      name,
      normalizedCode: normalize(value),
      normalizedName: normalize(name),
      stateCode: state.code,
      words: normalize(`${label} ${state.name} ${abbreviation} ${value}`).split(
        " ",
      ),
    }));
  })
  .sort((a, b) => a.choice.name.localeCompare(b.choice.name));

const regionsByCode = new Map(
  regions.map((region) => [region.choice.value, region]),
);

const statewide = regions.filter(
  ({ choice, stateCode }) => choice.value === stateCode,
);

export function subscriptionRegionLabel(regionCode: string) {
  const code = regionCode.trim().toUpperCase();
  return regionsByCode.get(code)?.choice.name ?? code;
}

export function subscriptionRegionName(regionCode: string) {
  const code = regionCode.trim().toUpperCase();
  return regionsByCode.get(code)?.name ?? code;
}

export function suggestSubscriptionRegions(
  input: string,
  allowsState: (stateCode: string) => boolean,
) {
  if (!input.trim()) {
    return matchingChoices(
      statewide.filter(({ stateCode }) => allowsState(stateCode)),
      "",
    );
  }

  const query = countyQuery(input);
  if (!query) return [];

  return matchingChoices(
    regions.filter(({ stateCode }) => allowsState(stateCode)),
    query,
  );
}

type SearchRegion = Pick<
  (typeof regions)[number],
  "choice" | "normalizedCode" | "normalizedName" | "words"
>;

function matchingChoices(candidates: SearchRegion[], query: string) {
  const words = query.split(" ");
  return rankedChoices(
    candidates,
    ({ normalizedCode, normalizedName, words: regionWords }) => {
      if (!query || query === normalizedCode || query === normalizedName)
        return 0;
      if (normalizedName.startsWith(query)) return 1;
      return words.every((word) =>
        regionWords.some((entry) => entry.startsWith(word)),
      )
        ? 2
        : undefined;
    },
  ).map(({ choice }) => choice);
}

export function suggestRemovalRegions(input: string, regionCodes: string[]) {
  const remainingCodes = new Set(regionCodes);
  const candidates: SearchRegion[] = [];
  for (const region of regions) {
    if (remainingCodes.delete(region.choice.value)) candidates.push(region);
  }
  for (const code of remainingCodes) {
    const normalizedCode = normalize(code);
    candidates.push({
      choice: { name: code, value: code },
      normalizedCode,
      normalizedName: normalizedCode,
      words: normalizedCode.split(" "),
    });
  }
  candidates.sort((a, b) => a.choice.name.localeCompare(b.choice.name));
  const query = countyQuery(input);
  return matchingChoices(candidates, query);
}
