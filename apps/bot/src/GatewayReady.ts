import { DiscordGatewayLayer } from "@scrubjay/discord/DiscordGateway";
import { DiscordGateway, SendEvent } from "dfx/gateway";
import { Effect, Layer } from "effect";
import { Discord } from "dfx";

export const GatewayReadyLive = Layer.effectDiscard(
  Effect.gen(function* () {
    const gateway = yield* DiscordGateway;
    yield* Effect.forkScoped(
      gateway.handleDispatch("READY", () =>
        Effect.gen(function* () {
          SendEvent.presenceUpdate({
            status: Discord.PresenceUpdateStatus.Online,
            activities: [
              { type: Discord.ActivityType.Watching, name: "for rare birds" },
            ],
            since: null,
            afk: false,
          });
        }),
      ),
    );
  }),
).pipe(Layer.provide(DiscordGatewayLayer));
