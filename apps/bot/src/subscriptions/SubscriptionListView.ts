import { Discord } from "dfx";
import type { Effect } from "effect";
import { listNavigation } from "../commands/ListNavigation.js";
import { PAGE_SIZE, pageRange } from "../Pagination.js";
import {
  subscriptionRegionLabel,
  subscriptionRegionName,
} from "./RegionCatalog.js";
import type { subscriptionPage } from "./Subscriptions.js";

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

  const regionsByState = Map.groupBy(
    subscriptions,
    ({ stateCode }) => stateCode,
  );
  const options = subscriptions.map(({ countyCode, stateCode }) =>
    countyCode === "*"
      ? {
          label: `${subscriptionRegionName(stateCode)} — all counties`,
          value: stateCode,
        }
      : { label: subscriptionRegionLabel(countyCode), value: countyCode },
  );
  const pages = Math.ceil(total / PAGE_SIZE);
  const count = `${total} subscription${total === 1 ? "" : "s"}`;
  const embed = {
    color: EMBED_COLOR,
    fields: Array.from(regionsByState, ([stateCode, regions]) => ({
      name: subscriptionRegionName(stateCode),
      value: regions
        .map(
          ({ countyCode }) =>
            `• ${countyCode === "*" ? "All counties" : subscriptionRegionName(countyCode)}`,
        )
        .join("\n"),
    })),
    footer: {
      text:
        pages > 1
          ? `${pageRange(page, subscriptions.length)} of ${count}`
          : count,
    },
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
    ...listNavigation("subscription", page, pages - 1),
  ];

  return { components, embeds: [embed] };
}
