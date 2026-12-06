import { DiscordGatewayLayer } from "@scrubjay/discord/DiscordGateway";
import { DiscordGateway } from "dfx/gateway";
import { Effect, Layer } from "effect";

export const GatewayReadyLive = Layer.effectDiscard(
  Effect.gen(function* () {
    const gateway = yield* DiscordGateway;
    yield* Effect.forkScoped(
      gateway.handleDispatch("READY", () => Effect.logInfo("Discord gateway ready")),
    );
  }),
).pipe(Layer.provide(DiscordGatewayLayer));
