import { Config, Effect, Layer } from "effect";
import { DiscordFeaturesLive } from "./commands/DiscordFeatures.ts";
import { AlertQueueLive } from "./dispatch/AlertQueue.ts";
import { AlertSenderLive } from "./dispatch/AlertSender.ts";
import { HealthCheckLive } from "./health/HealthCheck.ts";
import { HealthHttpLive } from "./health/HealthHttp.ts";
import { HealthStateLive } from "./health/HealthState.ts";
import { WorkersLive } from "./Workers.ts";

const enabledWorkers = Layer.unwrap(
  Config.Boolean("SCRUBJAY_WORKERS_ENABLED").pipe(
    Config.withDefault(false),
    Config.map((enabled) =>
      enabled
        ? WorkersLive.pipe(Layer.provide(AlertSenderLive))
        : Layer.effectDiscard(
            Effect.logInfo(
              "eBird ingest, dispatch and retention workers are disabled",
            ),
          ),
    ),
  ),
);

export const BotLive = Layer.merge(
  DiscordFeaturesLive,
  HealthHttpLive.pipe(Layer.provide(HealthCheckLive)),
).pipe(
  Layer.provide(enabledWorkers),
  Layer.provide([AlertQueueLive, HealthStateLive]),
);
