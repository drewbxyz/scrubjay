import { Discord } from "dfx";
import type { Effect } from "effect";
import {
  subscriptionRegionLabel,
  subscriptionRegionName,
} from "./RegionCatalog.js";
import { PAGE_SIZE, type subscriptionPage } from "./Subscriptions.js";

const COMPONENT = Discord.MessageComponentTypes;
const EMBED_COLOR = 0x4a90d9;
const TITLE = "Channel subscriptions";

export function subscriptionListView({
  page,
  total,
  subscriptions,
}: Effect.Success<
  ReturnType<typeof subscriptionPage>
>): Discord.IncomingWebhookUpdateRequestPartial {
  if (total === 0) {
    return {
      components: [],
      embeds: [
        {
          color: EMBED_COLOR,
          description:
            "This channel has no subscriptions yet. Use `/subscription add` to choose a region.",
          title: TITLE,
        },
      ],
    };
  }

  const regionsByState = new Map<string, string[]>();
  const options = subscriptions.map(({ countyCode, stateCode }) => {
    const statewide = countyCode === "*";
    const region = statewide
      ? "All counties"
      : subscriptionRegionName(countyCode);
    const regions = regionsByState.get(stateCode);
    if (regions) regions.push(region);
    else regionsByState.set(stateCode, [region]);
    return statewide
      ? {
          label: `${subscriptionRegionName(stateCode)} — all counties`,
          value: stateCode,
        }
      : { label: subscriptionRegionLabel(countyCode), value: countyCode };
  });

  const pages = Math.ceil(total / PAGE_SIZE);
  const first = page * PAGE_SIZE + 1;
  const last = first + subscriptions.length - 1;
  const range = first === last ? String(first) : `${first}–${last}`;
  const count = `${total} subscription${total === 1 ? "" : "s"}`;
  const embed = {
    color: EMBED_COLOR,
    fields: Array.from(regionsByState, ([stateCode, regions]) => ({
      name: subscriptionRegionName(stateCode),
      value: regions.map((region) => `• ${region}`).join("\n"),
    })),
    footer: { text: pages > 1 ? `${range} of ${count}` : count },
    title: TITLE,
  };

  const components: Discord.ActionRowComponentForMessageRequest[] = [
    {
      components: [
        {
          custom_id: `subscription/list/remove/${page}`,
          options,
          placeholder: "Remove a subscription",
          type: COMPONENT.STRING_SELECT,
        },
      ],
      type: COMPONENT.ACTION_ROW,
    },
  ];

  if (pages > 1) {
    components.push({
      components: [
        {
          custom_id: `subscription/list/nav/${page - 1}`,
          disabled: page === 0,
          label: "Previous",
          style: Discord.ButtonStyleTypes.SECONDARY,
          type: COMPONENT.BUTTON,
        },
        {
          custom_id: `subscription/list/nav/${page + 1}`,
          disabled: page === pages - 1,
          label: "Next",
          style: Discord.ButtonStyleTypes.SECONDARY,
          type: COMPONENT.BUTTON,
        },
      ],
      type: COMPONENT.ACTION_ROW,
    });
  }

  return { components, embeds: [embed] };
}
