import { NodeRuntime } from "@effect/platform-node";
import { Config, Layer, References } from "effect";
import { GatewayReadyLive } from "./GatewayReady.ts";

const LogLevelLive = Layer.effect(
  References.MinimumLogLevel,
  Config.withDefault(Config.Boolean("DEBUG"), false).pipe(
    Config.map((dbg) => (dbg ? "All" : "Info")),
  ),
);

const MainLive = Layer.mergeAll(GatewayReadyLive).pipe(
  Layer.provide(LogLevelLive),
);

NodeRuntime.runMain(Layer.launch(MainLive));
