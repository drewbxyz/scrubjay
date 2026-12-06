import { NodeHttpServer, NodeRuntime } from "@effect/platform-node";
import { DiscordGatewayLayer } from "@scrubjay/discord/DiscordGateway";
import * as Otel from "@scrubjay/shared/Otel";
import { Config, Layer, Logger, References } from "effect";
import { createServer } from "node:http";
import { BotLive } from "./Bot.ts";
import { DatabaseLive } from "./db/Database.ts";

const levels = {
  trace: "Trace",
  debug: "Debug",
  info: "Info",
  warn: "Warn",
  error: "Error",
  fatal: "Fatal",
  silent: "None",
} as const;

const LogLevelLive = Layer.effect(
  References.MinimumLogLevel,
  Config.Literals(
    ["trace", "debug", "info", "warn", "error", "fatal", "silent"],
    "LOG_LEVEL",
  ).pipe(
    Config.withDefault(undefined),
    Config.flatMap((level) =>
      level
        ? Config.succeed(levels[level])
        : Config.Boolean("DEBUG").pipe(
            Config.withDefault(false),
            Config.map((debug) => (debug ? "Debug" : "Info")),
          ),
    ),
  ),
);

const ServerLive = NodeHttpServer.layerConfig(createServer, {
  port: Config.Port("PORT").pipe(Config.withDefault(3000)),
});

const MainLive = BotLive.pipe(
  Layer.provide([DatabaseLive, DiscordGatewayLayer, ServerLive]),
  Layer.provide(Otel.layer("scrubjay-discord")),
  Layer.provide([LogLevelLive, Logger.layer([Logger.consoleJson])]),
);

NodeRuntime.runMain(Layer.launch(MainLive));
