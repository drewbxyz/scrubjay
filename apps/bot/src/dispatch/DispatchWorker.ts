import {
  Clock,
  Context,
  Effect,
  Exit,
  Layer,
  Metric,
  Queue,
  Request,
  RequestResolver,
  Semaphore,
} from "effect";
import { HealthState } from "../health/HealthState.ts";
import { withJobTelemetry } from "../JobTelemetry.ts";
import { alertOutcomes, queueDepth } from "./AlertMetrics.js";
import {
  AlertQueue,
  type AlertRef,
  PENDING_ALERT_LIMIT,
  type PendingAlertRow,
} from "./AlertQueue.js";
import { AlertSender } from "./AlertSender.js";
import { classifySendError } from "./DiscordSendError.js";
import { type DispatchPlan, planEBirdAlerts } from "./EBirdAlertFormatter.js";

const DISPATCH_WINDOW_MS = 15 * 60 * 1000;
const SEND_CONCURRENCY = 4;
const RETRY_DELAY_MS = 60_000;

const sentAlerts = Metric.withAttributes(alertOutcomes, { status: "sent" });
const failedAlerts = Metric.withAttributes(alertOutcomes, { status: "failed" });
const transientAlerts = Metric.withAttributes(alertOutcomes, {
  status: "transient",
});
type RetryWindow = { retryAt: number; expiresAt: number };

const expiresAt = (alert: PendingAlertRow) =>
  alert.createdAtCeilingMs + DISPATCH_WINDOW_MS;

const alertKey = (alert: PendingAlertRow) =>
  JSON.stringify([alert.channelId, alert.speciesCode, alert.subId]);

interface RecordSent
  extends Request.Request<
    void,
    Effect.Error<ReturnType<typeof AlertQueue.Service.record>>
  > {
  readonly alerts: readonly AlertRef[];
}
const RecordSent = Request.of<RecordSent>();

const dispatchPage = Effect.fn("DispatchWorker.page")(function* (
  queue: typeof AlertQueue.Service,
  sender: typeof AlertSender.Service,
  pending: PendingAlertRow[],
  retryTimes: Map<string, RetryWindow>,
  goneChannels: Set<string>,
) {
  const sendSlots = yield* Semaphore.make(SEND_CONCURRENCY);
  // Channels can share an INSERT while each waits for its own durable outcome.
  const sentLedger = RequestResolver.make<RecordSent>((entries) =>
    Effect.gen(function* () {
      const alerts = entries.flatMap(({ request }) => request.alerts);
      const result = yield* Effect.exit(queue.record(alerts, "sent"));
      if (Exit.hasFails(result) && entries.length > 1) {
        // Isolate a rejected row so other channels can still record their sends.
        for (const entry of entries) {
          entry.completeUnsafe(
            yield* Effect.exit(queue.record(entry.request.alerts, "sent")),
          );
        }
        return;
      }
      for (const entry of entries) entry.completeUnsafe(result);
    }),
  );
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
            if (goneChannels.has(channelId)) return;
            const attempt = yield* sendSlots.withPermit(
              Effect.gen(function* () {
                const now = yield* Clock.currentTimeMillis;
                const active = planned.alerts.filter(
                  (alert) =>
                    expiresAt(alert) > now &&
                    (retryTimes.get(alertKey(alert))?.retryAt ?? 0) <= now,
                );
                const plan =
                  active.length === planned.alerts.length
                    ? planned
                    : planEBirdAlerts(active)[0];
                if (!plan) return;

                return {
                  plan,
                  sent: yield* Effect.result(
                    sender.send(channelId, plan.message),
                  ),
                };
              }),
            );
            if (!attempt) return;
            const { plan, sent } = attempt;
            const retry = Effect.gen(function* () {
              const failedAt = yield* Clock.currentTimeMillis;
              for (const alert of plan.alerts) {
                retryTimes.set(alertKey(alert), {
                  expiresAt: expiresAt(alert),
                  retryAt: failedAt + RETRY_DELAY_MS,
                });
              }
            });

            yield* Effect.gen(function* () {
              if (sent._tag === "Success") {
                yield* Effect.request(
                  RecordSent({ alerts: plan.alerts }),
                  sentLedger,
                );
                yield* Metric.update(sentAlerts, plan.alerts.length);
                return;
              }

              const failure = classifySendError(sent.failure);
              if (failure.kind === "transient") {
                yield* retry;
                yield* Metric.update(transientAlerts, plan.alerts.length);
                yield* Effect.logWarning(
                  `Send failed for channel ${channelId}; alerts stay pending`,
                  sent.failure,
                );
                return;
              }

              const detail = `discord:${failure.code}`;
              if (failure.channelGone) {
                goneChannels.add(channelId);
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
                return retry.pipe(
                  Effect.andThen(
                    Effect.logError(
                      `Could not persist delivery outcome for channel ${channelId}`,
                      error,
                    ),
                  ),
                );
              }),
            );
          }),
        { discard: true },
      ),
    // Keep send slots available while another group of channels commits.
    { concurrency: SEND_CONCURRENCY * 2, discard: true },
  );
});

const makeDispatchPass = Effect.gen(function* () {
  const queue = yield* AlertQueue;
  const sender = yield* AlertSender;
  const health = yield* HealthState;
  const retryTimes = new Map<string, RetryWindow>();
  const lock = yield* Semaphore.make(1);
  const runOnce = Effect.gen(function* () {
    yield* health.recordDispatchTick;
    const started = yield* Clock.currentTimeMillis;
    for (const [key, window] of retryTimes) {
      if (window.retryAt <= started || window.expiresAt <= started)
        retryTimes.delete(key);
    }
    const goneChannels = new Set<string>();
    let after: PendingAlertRow | undefined;
    for (;;) {
      const now = yield* Clock.currentTimeMillis;
      const pending = yield* queue.pendingPage(
        new Date(now - DISPATCH_WINDOW_MS),
        after,
      );
      if (!after) yield* Metric.update(queueDepth, pending.length);
      yield* dispatchPage(queue, sender, pending, retryTimes, goneChannels);
      if (pending.length < PENDING_ALERT_LIMIT) break;
      // Advance past this page even when its alerts still lack ledger rows.
      after = pending.at(-1);
    }

    let retryAt: number | undefined;
    for (const window of retryTimes.values()) {
      if (window.retryAt < window.expiresAt) {
        retryAt = Math.min(retryAt ?? window.retryAt, window.retryAt);
      }
    }
    return retryAt;
  }).pipe(
    Effect.withSpan("DispatchWorker.pass"),
    withJobTelemetry("dispatch"),
    lock.withPermit,
  );
  return { runOnce };
});

export class DispatchPass extends Context.Service<
  DispatchPass,
  Effect.Success<typeof makeDispatchPass>
>()("DispatchPass") {}
export const DispatchPassLive = Layer.effect(DispatchPass, makeDispatchPass);

export class DispatchWorker extends Context.Service<
  DispatchWorker,
  { wake: Effect.Effect<void> }
>()("DispatchWorker") {}

export const DispatchWorkerLive = Layer.effect(
  DispatchWorker,
  Effect.gen(function* () {
    const { runOnce } = yield* DispatchPass;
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

          retryAt = yield* runOnce.pipe(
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
