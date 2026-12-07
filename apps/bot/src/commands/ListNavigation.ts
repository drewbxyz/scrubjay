import { Discord } from "dfx";

export function listNavigation(
  command: "filter" | "subscription",
  page: number,
  lastPage: number,
): Discord.ActionRowComponentForMessageRequest[] {
  if (lastPage === 0) return [];
  const button = (label: string, target: number) => ({
    custom_id: `${command}/list/nav/${target}`,
    disabled: target < 0 || target > lastPage,
    label,
    style: Discord.ButtonStyleTypes.SECONDARY,
    type: Discord.MessageComponentTypes.BUTTON,
  });
  return [
    {
      components: [button("Previous", page - 1), button("Next", page + 1)],
      type: Discord.MessageComponentTypes.ACTION_ROW,
    },
  ];
}
