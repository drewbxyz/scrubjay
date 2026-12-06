import { Clock, Context, Effect, Layer, Metric, Queue } from "effect";
import { HealthState } from "../health/HealthState.ts";
import { withJobTelemetry } from "../JobTelemetry.ts";
import { alertOutcomes, queueDepth } from "./AlertMetrics.js";
import {
  AlertQueue,
  PENDING_ALERT_LIMIT,
  type PendingAlertRow,
} from "./AlertQueue.js";
import { AlertSender } from "./AlertSender.js";
import { classifySendError } from "./DiscordSendError.js";
import { type DispatchPlan, planEBirdAlerts } from "./EBirdAlertFormatter.js";

const DISPATCH_WINDOW_MS = 15 * 60 * 1000;
const SWEEP_FLOOR_MS = 7 * 24 * 60 * 60 * 1000;
const CHANNEL_CONCURRENCY = 4;
const RETRY_DELAY_MS = 60_000;

const sentAlerts = Metric.withAttributes(alertOutcomes, { status: "sent" });
const failedAlerts = Metric.withAttributes(alertOutcomes, { status: "failed" });
const transientAlerts = Metric.withAttributes(alertOutcomes, {
  status: "transient",
});
const expiredAlerts = Metric.withAttributes(alertOutcomes, {
  status: "expired",
});

const expiresAt = (alert: PendingAlertRow) =>
  alert.createdAtCeilingMs + DISPATCH_WINDOW_MS;

const dispatchPage = Effect.fn("DispatchWorker.page")(function* (
  pending: PendingAlertRow[],
  unresolved: Set<number>,
) {
  const queue = yield* AlertQueue;
  const sender = yield* AlertSender;
  const plansByChannel = new Map<string, DispatchPlan<PendingAlertRow>[]>();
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
        (planned) =>
          Effect.gen(function* () {
            const now = yield* Clock.currentTimeMillis;
            const active = planned.alerts.filter(
              (alert) => expiresAt(alert) > now,
            );
            const plan =
              active.length === planned.alerts.length
                ? planned
                : planEBirdAlerts(active)[0];
            if (!plan) return;

            const retry = () => {
              for (const alert of plan.alerts) unresolved.add(expiresAt(alert));
            };

            // Capture only the sender failure. A ledger error after a successful
            // send must leave the alert pending for at-least-once delivery.
            const sent = yield* Effect.result(
              sender.send(channelId, plan.message),
            );
            yield* Effect.gen(function* () {
              if (sent._tag === "Success") {
                yield* queue.record(plan.alerts, "sent");
                yield* Metric.update(sentAlerts, plan.alerts.length);
                return;
              }

              const failure = classifySendError(sent.failure);
              if (failure.kind === "transient") {
                retry();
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
              Effect.catch((error) => {
                retry();
                return Effect.logError(
                  `Could not persist delivery outcome for channel ${channelId}`,
                  error,
                );
              }),
            );
          }),
        { discard: true },
      ),
    { concurrency: CHANNEL_CONCURRENCY, discard: true },
  );
});

const dispatch = Effect.fn("DispatchWorker.pass")(function* () {
  const queue = yield* AlertQueue;
  const health = yield* HealthState;
  yield* health.recordDispatchTick;
  const unresolved = new Set<number>();
  let after: PendingAlertRow | undefined;
  for (;;) {
    const now = yield* Clock.currentTimeMillis;
    const pending = yield* queue.pendingPage(
      new Date(now - DISPATCH_WINDOW_MS),
      after,
    );
    if (!after) yield* Metric.update(queueDepth, pending.length);
    yield* dispatchPage(pending, unresolved);
    if (pending.length < PENDING_ALERT_LIMIT) break;
    // Advance past this page even when its alerts still lack ledger rows.
    after = pending.at(-1);
  }

  const sweptAt = yield* Clock.currentTimeMillis;
  const since = new Date(sweptAt - DISPATCH_WINDOW_MS);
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
  let retryAt: number | undefined;
  for (const expiry of unresolved) {
    if (expiry > sweptAt) {
      retryAt = Math.min(retryAt ?? sweptAt + RETRY_DELAY_MS, expiry);
    }
  }
  return retryAt;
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

    // One wake can wait while a pass is in flight. The same consumer waits
    // for either that signal or the deadline left by unresolved work.
    yield* Effect.forkScoped(
      Effect.gen(function* () {
        let retryAt: number | undefined;
        for (;;) {
          const take = Queue.take(wakeups);
          if (retryAt === undefined) {
            yield* take;
          } else {
            const now = yield* Clock.currentTimeMillis;
            yield* take.pipe(Effect.timeoutOption(Math.max(0, retryAt - now)));
          }

          retryAt = yield* dispatch().pipe(
            withJobTelemetry("dispatch"),
            Effect.catchCause((cause) =>
              Effect.logError("Dispatch pass failed", cause).pipe(
                Effect.andThen(Clock.currentTimeMillis),
                Effect.map((now) => now + RETRY_DELAY_MS),
              ),
            ),
          );
        }
      }),
    );

    return { wake };
  }),
);
