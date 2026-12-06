import { Clock, Context, Effect, Layer, Metric, Queue } from "effect";
import { HealthState } from "../health/HealthState.ts";
import { withJobTelemetry } from "../JobTelemetry.ts";
import { alertOutcomes, queueDepth } from "./AlertMetrics.js";
import { AlertQueue } from "./AlertQueue.js";
import { AlertSender } from "./AlertSender.js";
import { classifySendError } from "./DiscordSendError.js";
import { type DispatchPlan, planEBirdAlerts } from "./EBirdAlertFormatter.js";

const DISPATCH_WINDOW_MS = 15 * 60 * 1000;
const SWEEP_FLOOR_MS = 7 * 24 * 60 * 60 * 1000;
const CHANNEL_CONCURRENCY = 4;

const sentAlerts = Metric.withAttributes(alertOutcomes, { status: "sent" });
const failedAlerts = Metric.withAttributes(alertOutcomes, { status: "failed" });
const transientAlerts = Metric.withAttributes(alertOutcomes, {
  status: "transient",
});
const expiredAlerts = Metric.withAttributes(alertOutcomes, {
  status: "expired",
});

const dispatch = Effect.fn("DispatchWorker.pass")(function* () {
  const queue = yield* AlertQueue;
  const sender = yield* AlertSender;
  const health = yield* HealthState;
  yield* health.recordDispatchTick;
  const now = yield* Clock.currentTimeMillis;
  const since = new Date(now - DISPATCH_WINDOW_MS);
  const pending = yield* queue.pendingEBirdAlerts(since);
  yield* Metric.update(queueDepth, pending.length);

  const plansByChannel = new Map<string, DispatchPlan[]>();
  for (const plan of planEBirdAlerts(pending)) {
    const plans = plansByChannel.get(plan.channelId);
    if (plans) {
      plans.push(plan);
    } else {
      plansByChannel.set(plan.channelId, [plan]);
    }
  }

  yield* Effect.forEach(
    plansByChannel,
    ([channelId, plans]) =>
      Effect.forEach(
        plans,
        (plan) =>
          Effect.gen(function* () {
            // Capture only the sender failure. A ledger error after a successful
            // send must leave the alert pending for at-least-once delivery.
            const sent = yield* Effect.result(
              sender.send(channelId, plan.message),
            );
            if (sent._tag === "Success") {
              yield* queue.record(plan.alerts, "sent");
              yield* Metric.update(sentAlerts, plan.alerts.length);
              return;
            }

            const failure = classifySendError(sent.failure);
            if (failure.kind === "transient") {
              yield* Metric.update(transientAlerts, plan.alerts.length);
              yield* Effect.logWarning(
                `Send failed for channel ${channelId}; alerts stay pending`,
                sent.failure,
              );
              return;
            }

            const detail = `discord:${failure.code}`;
            if (failure.channelGone) {
              yield* queue.recordChannelGone(channelId, plan.alerts, detail);
            } else {
              yield* queue.record(plan.alerts, "failed", detail);
            }
            yield* Metric.update(failedAlerts, plan.alerts.length);
            yield* Effect.logWarning(
              `Send permanently failed for channel ${channelId} (discord:${failure.code})`,
            );
          }).pipe(
            Effect.catch((error) =>
              Effect.logError(
                `Could not persist delivery outcome for channel ${channelId}`,
                error,
              ),
            ),
          ),
        { discard: true },
      ),
    { concurrency: CHANNEL_CONCURRENCY, discard: true },
  );

  const expired = yield* queue.sweepExpired(
    since,
    new Date(since.getTime() - SWEEP_FLOOR_MS),
  );
  yield* Metric.update(expiredAlerts, expired.length);
  for (const alert of expired) {
    yield* Effect.logWarning(
      `Alert ${alert.alertId} for channel ${alert.channelId} expired unsent`,
    );
  }
});

export class DispatchWorker extends Context.Service<
  DispatchWorker,
  { wake: Effect.Effect<void> }
>()("DispatchWorker") {}

export const DispatchWorkerLive = Layer.effect(
  DispatchWorker,
  Effect.gen(function* () {
    const wakeups = yield* Queue.dropping<void>(1);
    const wake = Queue.offer(wakeups, undefined).pipe(Effect.asVoid);

    // Both recovery and ingest signal this same serial consumer. One wake can
    // wait while a pass is in flight, and further signals coalesce with it.
    yield* Effect.forkScoped(
      Queue.take(wakeups).pipe(
        Effect.andThen(
          dispatch().pipe(
            withJobTelemetry("dispatch"),
            Effect.catchCause((cause) =>
              Effect.logError("Dispatch pass failed", cause),
            ),
          ),
        ),
        Effect.forever,
      ),
    );
    yield* Effect.forkScoped(
      Effect.sleep("1 minute").pipe(Effect.andThen(wake), Effect.forever),
      { startImmediately: true },
    );

    return { wake };
  }),
);
