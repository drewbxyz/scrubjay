import { EBirdClient } from "@scrubjay/ebird/EBirdClient";
import { Layer } from "effect";
import { DiscordFeaturesLive } from "./commands/DiscordFeatures.ts";
import { AlertQueueLive } from "./dispatch/AlertQueue.ts";
import { AlertSenderLive } from "./dispatch/AlertSender.ts";
import { TaxonomyLive } from "./filters/Taxonomy.ts";
import { HealthCheckLive } from "./health/HealthCheck.ts";
import { HealthHttpLive } from "./health/HealthHttp.ts";
import { HealthStateLive } from "./health/HealthState.ts";
import { WorkersLive } from "./Workers.ts";

export const BotLive = Layer.merge(
  DiscordFeaturesLive.pipe(Layer.provide(TaxonomyLive)),
  HealthHttpLive.pipe(Layer.provide(HealthCheckLive)),
).pipe(
  Layer.provide(WorkersLive.pipe(Layer.provide(AlertSenderLive))),
  Layer.provide([AlertQueueLive, HealthStateLive, EBirdClient.layer]),
);
