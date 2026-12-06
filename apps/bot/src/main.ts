import { NodeRuntime } from "@effect/platform-node";
import * as Otel from "@scrubjay/shared/Otel";
import { Config, Layer, References } from "effect";
import { GatewayReadyLive } from "./GatewayReady.ts";

const LogLevelLive = Layer.effect(
  References.MinimumLogLevel,
  Config.withDefault(Config.Boolean("DEBUG"), false).pipe(
    Config.map((dbg) => (dbg ? "All" : "Info")),
  ),
);

const MainLive = GatewayReadyLive.pipe(
  Layer.provide(Otel.layer("scrubjay-discord")),
  Layer.provide(LogLevelLive),
);

NodeRuntime.runMain(Layer.launch(MainLive));
