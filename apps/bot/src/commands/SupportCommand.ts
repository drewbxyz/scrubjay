import { Discord, DiscordREST, Ix } from "dfx";
import { Config, Effect, Layer } from "effect";
import { deferredReply, registerInteractions } from "./InteractionResponse.js";

const maxSnowflake = (1n << 64n) - 1n;

const supportChannelConfig = Config.String("DISCORD_SUPPORT_CHANNEL_ID").pipe(
  Config.withDefault(""),
  Config.map((value) => {
    const id = value.trim();
    return /^[1-9]\d{16,19}$/.test(id) && BigInt(id) <= maxSnowflake
      ? id
      : undefined;
  }),
);

const createSupportInvite = (channelId: string) =>
  Effect.gen(function* () {
    const rest = yield* DiscordREST;
    const invite = yield* rest.createChannelInvite(channelId, {
      max_age: 3600,
      max_uses: 1,
      unique: true,
    });
    const name = "guild" in invite ? invite.guild?.name?.trim() : undefined;
    const destination = name
      ? name.replaceAll(/[\\*_~|<>[\]()`]/g, "\\$&")
      : "the support server";
    return {
      content: `Join ${destination}: <https://discord.gg/${invite.code}>`,
    };
  });

export const supportInteractions = Effect.gen(function* () {
  const channelId = yield* supportChannelConfig;
  if (!channelId) return Ix.builder;
  const rest = yield* DiscordREST;
  return Ix.builder.add(
    Ix.global(
      {
        description: "Get an invite to the ScrubJay support server",
        name: "support",
        type: Discord.ApplicationCommandType.CHAT,
      },
      Effect.provideService(
        deferredReply(createSupportInvite(channelId)),
        DiscordREST,
        rest,
      ),
    ),
  );
});

export const SupportCommandLive = Layer.effectDiscard(
  supportInteractions.pipe(Effect.flatMap(registerInteractions)),
);
