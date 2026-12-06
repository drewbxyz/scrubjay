import { Config, Effect, Layer, Schema } from "effect";
import { HttpMiddleware } from "effect/http";
import { DiscordFeaturesLive } from "./commands/DiscordFeatures.ts";
import { AlertQueueLive } from "./dispatch/AlertQueue.ts";
import { AlertSenderLive } from "./dispatch/AlertSender.ts";
import { ManagementHealthLive } from "./health/HealthCheck.ts";
import { HealthStateLive } from "./health/HealthState.ts";
import { CountiesLive } from "./http/Counties.ts";
import { ManagementConfig, serveManagement } from "./http/Management.ts";
import { ManagementDiscordLive } from "./http/ManagementDiscord.ts";
import { WorkersLive } from "./Workers.ts";

const enabledWorkers = Layer.unwrap(
  Config.Boolean("SCRUBJAY_WORKERS_ENABLED").pipe(
    Config.withDefault(false),
    Config.map((enabled) =>
      enabled
        ? WorkersLive.pipe(Layer.provide(AlertSenderLive))
        : Layer.effectDiscard(
            Effect.logInfo("eBird ingest, dispatch and retention workers are disabled"),
          ),
    ),
  ),
);

const managementConfig = Layer.effect(
  ManagementConfig,
  Config.schema(
    Schema.Redacted(Schema.String.check(Schema.isMinLength(32))),
    "SCRUBJAY_API_TOKEN",
  ).pipe(
    Config.withDefault(undefined),
    Config.map((token) => ({ token })),
  ),
);

const management = serveManagement().pipe(
  Layer.provide([
    CountiesLive,
    ManagementDiscordLive,
    ManagementHealthLive,
    managementConfig,
    Layer.succeed(HttpMiddleware.TracerDisabledWhen, ({ url }) =>
      /^\/health\/?(?:\?|$)/i.test(url),
    ),
  ]),
);

export const BotLive = Layer.merge(DiscordFeaturesLive, management).pipe(
  Layer.provide(enabledWorkers),
  Layer.provide([AlertQueueLive, HealthStateLive]),
);
