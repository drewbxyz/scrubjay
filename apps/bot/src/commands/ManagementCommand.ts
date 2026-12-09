import { Discord, Perms } from "dfx";
import { Data } from "effect";
import { reply } from "./InteractionResponse.js";

const OPTION = Discord.ApplicationCommandOptionType;
const ADMINISTRATOR = Discord.Permissions.Administrator;

export class UnsupportedInteraction extends Data.TaggedError(
  "UnsupportedInteraction",
) {}

export const permissionDenied = (target: "filters" | "subscriptions") =>
  reply(`You need the Administrator permission to manage ${target}.`, true);

export const managementCommand = (
  name: string,
  description: string,
  input: string,
  inputDescription: string,
  actions: Record<"add" | "remove" | "list", string>,
) => ({
  contexts: [Discord.InteractionContextType.GUILD],
  // Discord expects a decimal string, but dfx types this field as a number.
  default_member_permissions: ADMINISTRATOR.toString() as unknown as number,
  description,
  name,
  options: (["add", "remove", "list"] as const).map((name) => ({
    description: actions[name],
    name,
    ...(name === "list"
      ? {}
      : {
          options: [
            {
              autocomplete: true,
              description: inputDescription,
              name: input,
              required: true,
              type: OPTION.STRING,
            },
          ],
        }),
    type: OPTION.SUB_COMMAND,
  })),
  type: Discord.ApplicationCommandType.CHAT,
});

export const hasAdministrator = (interaction: Discord.APIInteraction) =>
  "guild_id" in interaction &&
  Boolean(interaction.guild_id) &&
  "member" in interaction &&
  Perms.has(ADMINISTRATOR)(interaction.member?.permissions ?? "0");

export const managementOptions = (
  data:
    | Discord.APIChatInputApplicationCommandInteractionData
    | Discord.APIApplicationCommandAutocompleteInteraction["data"],
  inputName: string,
) => {
  const sub = data.options?.find(
    (option) => option.type === OPTION.SUB_COMMAND,
  );
  if (!sub || !["add", "remove", "list"].includes(sub.name)) return;
  const input = sub.options
    ?.filter((option) => option.type === OPTION.STRING)
    .find((option) => option.name === inputName);
  return { action: sub.name, input };
};
