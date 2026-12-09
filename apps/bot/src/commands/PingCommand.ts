import { Discord, Ix } from "dfx";
import { Clock, Effect, Layer } from "effect";
import { registerInteractions, reply } from "./InteractionResponse.js";

const DISCORD_EPOCH = 1_420_070_400_000;

export const pingInteractions = Ix.builder.add(
  Ix.global(
    {
      description: "Responds with latency",
      name: "ping",
      type: Discord.ApplicationCommandType.CHAT,
    },
    Effect.gen(function* () {
      const interaction = yield* Ix.Interaction;
      const created = Number(BigInt(interaction.id) >> 22n) + DISCORD_EPOCH;
      const latency = (yield* Clock.currentTimeMillis) - created;
      return reply(
        latency < 0
          ? `Something weird happened... latency was ${latency}ms`
          : `Pong! Latency: ${latency}ms`,
        false,
      );
    }),
  ),
);

export const PingCommandLive = Layer.effectDiscard(
  registerInteractions(pingInteractions),
);
