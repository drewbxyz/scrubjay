import { createServer } from "node:http";
import {
  NodeFileSystem,
  NodeHttpServer,
  NodeRuntime,
} from "@effect/platform-node";
import { DiscordGatewayLayer } from "@scrubjay/discord/DiscordGateway";
import { EBirdClient } from "@scrubjay/ebird/EBirdClient";
import * as Otel from "@scrubjay/shared/Otel";
import {
  Config,
  ConfigProvider,
  Effect,
  Layer,
  Logger,
  References,
  Struct,
} from "effect";
import { FilterCommandLive } from "./commands/FilterCommand.ts";
import { CommandRegistryLive } from "./commands/InteractionResponse.ts";
import { PingCommandLive } from "./commands/PingCommand.ts";
import { SubscriptionCommandLive } from "./commands/SubscriptionCommand.ts";
import { SupportCommandLive } from "./commands/SupportCommand.ts";
import { DatabaseLive } from "./db/Database.ts";
import { migrateDatabase } from "./db/migrate.ts";
import { AlertQueueLive } from "./dispatch/AlertQueue.ts";
import { AlertSenderLive } from "./dispatch/AlertSender.ts";
import { FilterReactionsLive } from "./filters/FilterReactions.ts";
import { TaxonomyLive } from "./filters/Taxonomy.ts";
import { HealthCheckLive } from "./health/HealthCheck.ts";
import { HealthHttpLive } from "./health/HealthHttp.ts";
import { HealthStateLive } from "./health/HealthState.ts";
import { WorkersLive } from "./Workers.ts";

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
  Config.Literals(Struct.keys(levels), "LOG_LEVEL").pipe(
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

const MainLive = Layer.mergeAll(
  PingCommandLive,
  FilterCommandLive,
  SubscriptionCommandLive,
  SupportCommandLive,
  FilterReactionsLive,
  HealthHttpLive.pipe(Layer.provide(HealthCheckLive)),
).pipe(
  Layer.provide([CommandRegistryLive, TaxonomyLive]),
  Layer.provide(WorkersLive.pipe(Layer.provide(AlertSenderLive))),
  Layer.provide([AlertQueueLive, HealthStateLive, EBirdClient.layer]),
  Layer.provide([DiscordGatewayLayer, ServerLive]),
  Layer.provide(Layer.effectDiscard(migrateDatabase)),
  Layer.provide(DatabaseLive),
  Layer.provide(Otel.layer("scrubjay-discord")),
  Layer.provide([LogLevelLive, Logger.layer([Logger.consoleJson])]),
  Layer.provide(DotEnvLive),
);

NodeRuntime.runMain(Layer.launch(MainLive));
