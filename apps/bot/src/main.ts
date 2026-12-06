import { createServer } from "node:http";
import {
  NodeFileSystem,
  NodeHttpServer,
  NodeRuntime,
} from "@effect/platform-node";
import { DiscordGatewayLayer } from "@scrubjay/discord/DiscordGateway";
import * as Otel from "@scrubjay/shared/Otel";
import {
  Config,
  ConfigProvider,
  Effect,
  Layer,
  Logger,
  References,
} from "effect";
import { BotLive } from "./Bot.ts";
import { DatabaseLive } from "./db/Database.ts";
import { migrateDatabase } from "./db/migrate.ts";

const levels = {
  debug: "Debug",
  error: "Error",
  fatal: "Fatal",
  info: "Info",
  silent: "None",
  trace: "Trace",
  warn: "Warn",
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

const DotEnvLive = ConfigProvider.layerAdd(
  ConfigProvider.fromDotEnv().pipe(
    Effect.catchIf(
      (error) => error.reason._tag === "NotFound",
      () => Effect.succeed(ConfigProvider.fromUnknown({})),
    ),
  ),
).pipe(Layer.provide(NodeFileSystem.layer));

const MainLive = BotLive.pipe(
  Layer.provide([DiscordGatewayLayer, ServerLive]),
  Layer.provide(Layer.effectDiscard(migrateDatabase)),
  Layer.provide(DatabaseLive),
  Layer.provide(Otel.layer("scrubjay-discord")),
  Layer.provide([LogLevelLive, Logger.layer([Logger.consoleJson])]),
  Layer.provide(DotEnvLive),
);

NodeRuntime.runMain(Layer.launch(MainLive));
