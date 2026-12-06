import { Discord, DiscordConfig, Intents } from "dfx";
import { Config } from "effect";

export const DiscordConfigLayer = DiscordConfig.layerConfig({
  token: Config.Redacted("DISCORD_BOT_TOKEN").pipe(
    Config.withDefault(undefined),
    Config.flatMap((token) =>
      token ? Config.succeed(token) : Config.Redacted("DISCORD_TOKEN"),
    ),
  ),
  gateway: {
    intents: Config.succeed(
      Intents.fromList(["GuildMessages", "Guilds", "GuildMessageReactions"]),
    ),
    presence: Config.succeed({
      status: Discord.PresenceUpdateStatus.Online,
      activities: [{ type: Discord.ActivityType.Watching, name: "for rare birds" }],
      since: null,
      afk: false,
    }),
  },
});
