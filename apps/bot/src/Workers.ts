import {
  Config,
  Context,
  Cron,
  Effect,
  Layer,
  Metric,
  Schedule,
  Semaphore,
} from "effect";
import { alertOutcomes } from "./dispatch/AlertMetrics.ts";
import { AlertQueue } from "./dispatch/AlertQueue.ts";
import {
  DispatchPassLive,
  DispatchWorker,
  DispatchWorkerLive,
} from "./dispatch/DispatchWorker.ts";
import { Ingest, IngestLive } from "./ingest/Ingest.ts";
import { withJobTelemetry } from "./JobTelemetry.ts";
import { Retention, RetentionLive } from "./Retention.ts";

const suppressedAlerts = Metric.withAttributes(alertOutcomes, {
  status: "suppressed",
});

const BootstrapLive = Layer.effectDiscard(
  Effect.gen(function* () {
    const ingest = yield* Ingest;
    const queue = yield* AlertQueue;
    yield* ingest.bootstrap;

    let sweepSuppressed = 0;
    for (;;) {
      const pending = yield* queue.pendingEBirdAlerts();
      if (pending.length === 0) break;

      yield* queue.record(pending, "suppressed");
      yield* Metric.update(suppressedAlerts, pending.length);
      sweepSuppressed += pending.length;
    }
    yield* Effect.logInfo("eBird startup population complete", {
      sweepSuppressed,
    });
  }).pipe(Effect.withSpan("Workers.bootstrap")),
);

const make = Effect.gen(function* () {
  const expression = yield* Config.String("EBIRD_POLL_CRON").pipe(
    Config.withDefault("*/15 * * * *"),
  );
  const pollCron = yield* Effect.fromResult(Cron.parse(expression));
  const ingestRegions = yield* Ingest;
  const prune = yield* Retention;
  const dispatch = yield* DispatchWorker;
  const ingestLock = yield* Semaphore.make(1);
  const ingest = ingestLock.withPermits(1)(
    ingestRegions.poll(dispatch.wake).pipe(withJobTelemetry("ingest")),
  );

  yield* Effect.forkScoped(
    ingest.pipe(
      Effect.catch((error) =>
        Effect.logError("eBird ingest tick failed", error),
      ),
      Effect.schedule(Schedule.cron(pollCron)),
      Effect.orDie,
    ),
  );
  yield* Effect.forkScoped(
    prune.pipe(
      withJobTelemetry("retention"),
      Effect.catch((error) =>
        Effect.logError("eBird retention tick failed", error),
      ),
      Effect.schedule(Schedule.cron("17 4 * * *")),
      Effect.orDie,
    ),
  );

  return { ingest };
});

export class Workers extends Context.Service<
  Workers,
  Effect.Success<typeof make>
>()("Workers") {}

export const WorkersLive = Layer.effect(Workers, make).pipe(
  // A suppression failure aborts acquisition before dispatch is forked.
  Layer.provide(
    DispatchWorkerLive.pipe(Layer.provide([BootstrapLive, DispatchPassLive])),
  ),
  Layer.provide([IngestLive, RetentionLive]),
);
