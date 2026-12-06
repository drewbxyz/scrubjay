import catalog from "./ebird-us-regions.json" with { type: "json" };

const statewideLabel = (name: string) => `${name} — all counties`;
const statewideChoices = catalog.states
  .map(({ name, code }) => ({ name: statewideLabel(name), value: code }))
  .sort((a, b) => a.name.localeCompare(b.name));

const normalize = (text: string) =>
  text
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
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

const CHOICE_LIMIT = 25;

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
    return statewideChoices
      .filter(({ value }) => allowsState(value))
      .slice(0, CHOICE_LIMIT);
  }

  const query = normalize(input)
    .replace(/\bcounty\b/g, "")
    .replace(/ +/g, " ")
    .trim();
  if (!query) return [];

  const words = query.split(" ");
  const exact = [];
  const prefixes = [];
  const matches = [];
  for (const {
    choice,
    normalizedCode,
    normalizedName,
    stateCode,
    words: regionWords,
  } of regions) {
    if (!allowsState(stateCode)) continue;
    if (query === normalizedCode || query === normalizedName) {
      exact.push(choice);
    } else if (normalizedName.startsWith(query)) {
      prefixes.push(choice);
    } else if (
      words.every((word) => regionWords.some((entry) => entry.startsWith(word)))
    ) {
      matches.push(choice);
    }
  }
  return [...exact, ...prefixes, ...matches].slice(0, CHOICE_LIMIT);
}
