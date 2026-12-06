import { Discord } from "dfx";
import type { Effect } from "effect";
import { PAGE_SIZE, type subscriptionPage } from "./Subscriptions.js";

const COMPONENT = Discord.MessageComponentTypes;
const EMBED_COLOR = 0x4a90d9;

export function subscriptionListView({
  page,
  total,
  subscriptions,
}: Effect.Success<
  ReturnType<typeof subscriptionPage>
>): Discord.IncomingWebhookUpdateRequestPartial {
  const pages = Math.ceil(total / PAGE_SIZE);
  const embed = {
    color: EMBED_COLOR,
    description: subscriptions
      .map(({ countyCode, stateCode }) =>
        countyCode === "*"
          ? `• \`${stateCode}\` · all counties`
          : `• \`${countyCode}\``,
      )
      .join("\n"),
    footer: {
      text:
        pages > 1
          ? `Page ${page + 1} of ${pages} · ${total} total`
          : `${total} subscription${total === 1 ? "" : "s"}`,
    },
    title: "Active subscriptions",
  };

  if (total === 0) {
    return {
      components: [],
      embeds: [
        {
          color: embed.color,
          description: "No subscriptions in this channel.",
          title: embed.title,
        },
      ],
    };
  }

  const components: Discord.ActionRowComponentForMessageRequest[] = [
    {
      components: [
        {
          custom_id: `subscription/list/remove/${page}`,
          options: subscriptions.map(({ countyCode, stateCode }) =>
            countyCode === "*"
              ? { label: `${stateCode} — all counties`, value: stateCode }
              : { label: countyCode, value: countyCode },
          ),
          placeholder: "Select a subscription to remove",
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
          label: "Prev",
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
