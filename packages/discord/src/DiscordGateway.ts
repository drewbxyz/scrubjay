import { NodeHttpClient, NodeSocket } from "@effect/platform-node";
import { DiscordREST } from "dfx";
import { DiscordIxLive, DispatchHook } from "dfx/gateway";
import { Config, Context, Effect, Layer, Metric } from "effect";
import { Socket } from "effect/socket";
import { DiscordConfigLayer } from "./DiscordConfig.ts";

export class DiscordApplication extends Context.Service<DiscordApplication>()(
  "app/DiscordApplication",
  {
    make: DiscordREST.use((rest) => rest.getMyApplication()).pipe(Effect.orDie),
  },
) {
  static readonly layer = Layer.effect(this, this.make);
}

const reconnects = Metric.counter("scrubjay.discord.gateway.reconnects", {
  description: "Discord gateway reconnect and resume events",
});

const GatewaySocketLive = Layer.effect(
  Socket.WebSocketConstructor,
  Effect.gen(function* () {
    const construct = yield* Socket.WebSocketConstructor;
    const context = yield* Effect.context();
    const gatewayUrl = yield* Config.String("DISCORD_GATEWAY_URL").pipe(
      Config.withDefault(undefined),
    );
    const disconnected = Metric.update(
      Metric.withAttributes(reconnects, { event: "reconnecting" }),
      1,
    ).pipe(
      Effect.andThen(Effect.logWarning("Discord gateway socket disconnected")),
    );

    return (url, options) => {
      const target = new URL(url);
      const initialUrl =
        gatewayUrl && target.hostname === "gateway.discord.gg"
          ? new URL(target.search, gatewayUrl).toString()
          : url;
      const socket = construct(initialUrl, options);
      socket.addEventListener(
        "close",
        (event) => {
          if (event.code !== 1000) Effect.runForkWith(context)(disconnected);
        },
        { once: true },
      );
      return socket;
    };
  }),
).pipe(Layer.provide(NodeSocket.layerWebSocketConstructor));

const GatewayLifecycleLive = Layer.succeed(
  DispatchHook,
  (payload, { shard }) => {
    switch (payload.t) {
      case "READY":
        return Effect.logInfo("Discord gateway ready", { shard });
      case "RESUMED":
        return Metric.update(
          Metric.withAttributes(reconnects, { event: "resume" }),
          1,
        ).pipe(
          Effect.andThen(Effect.logInfo("Discord gateway resumed", { shard })),
        );
      default:
        return Effect.void;
    }
  },
);

const DiscordLayer = DiscordIxLive.pipe(
  Layer.provideMerge(NodeHttpClient.layerUndici),
  Layer.provide([GatewaySocketLive, GatewayLifecycleLive, DiscordConfigLayer]),
);

export const DiscordGatewayLayer = DiscordApplication.layer.pipe(
  Layer.provideMerge(DiscordLayer),
);
