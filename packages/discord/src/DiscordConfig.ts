import { Discord, DiscordConfig, Intents } from "dfx";
import { Config } from "effect";

export const DiscordConfigLayer = DiscordConfig.layerConfig({
  gateway: {
    intents: Config.succeed(
      Intents.fromList(["GuildMessages", "Guilds", "GuildMessageReactions"]),
    ),
    presence: Config.succeed({
      activities: [
        { name: "for rare birds", type: Discord.ActivityType.Watching },
      ],
      afk: false,
      since: null,
      status: Discord.PresenceUpdateStatus.Online,
    }),
  },
  rest: {
    baseUrl: Config.String("DISCORD_API_BASE_URL").pipe(
      Config.withDefault("https://discord.com/api/v10"),
    ),
  },
  token: Config.Redacted("DISCORD_BOT_TOKEN").pipe(
    Config.withDefault(undefined),
    Config.flatMap((token) =>
      token ? Config.succeed(token) : Config.Redacted("DISCORD_TOKEN"),
    ),
  ),
});
