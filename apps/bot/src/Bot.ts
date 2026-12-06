import { EBirdClient } from "@scrubjay/ebird/EBirdClient";
import { Layer } from "effect";
import { DiscordFeaturesLive } from "./commands/DiscordFeatures.ts";
import { AlertQueueLive } from "./dispatch/AlertQueue.ts";
import { AlertSenderLive } from "./dispatch/AlertSender.ts";
import { HealthCheckLive } from "./health/HealthCheck.ts";
import { HealthHttpLive } from "./health/HealthHttp.ts";
import { HealthStateLive } from "./health/HealthState.ts";
import { WorkersLive } from "./Workers.ts";

export const BotLive = Layer.merge(
  DiscordFeaturesLive,
  HealthHttpLive.pipe(Layer.provide(HealthCheckLive)),
).pipe(
  Layer.provide(
    WorkersLive.pipe(Layer.provide([AlertSenderLive, EBirdClient.layer])),
  ),
  Layer.provide([AlertQueueLive, HealthStateLive]),
);
