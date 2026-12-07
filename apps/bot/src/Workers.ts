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
import { suppressedAlerts } from "./dispatch/AlertMetrics.ts";
import { AlertQueue } from "./dispatch/AlertQueue.ts";
import {
  DispatchPassLive,
  DispatchWorker,
  DispatchWorkerLive,
} from "./dispatch/DispatchWorker.ts";
import { Ingest, IngestLive } from "./ingest/Ingest.ts";
import { Retention, RetentionLive } from "./Retention.ts";
import { withJobTelemetry } from "./Telemetry.ts";

const bootstrap = Effect.gen(function* () {
  const ingest = yield* Ingest;
  const queue = yield* AlertQueue;
  const regions = yield* ingest.bootstrap;
  const { recovering, suppressed } = yield* queue.finishBootstrap(regions);
  yield* Metric.update(suppressedAlerts, suppressed);
  yield* Effect.logInfo("eBird startup population complete", {
    recovering,
    sweepSuppressed: suppressed,
  });
  return recovering;
}).pipe(Effect.withSpan("Workers.bootstrap"));

const make = Effect.gen(function* () {
  const expression = yield* Config.String("EBIRD_POLL_CRON").pipe(
    Config.withDefault("*/15 * * * *"),
  );
  const pollCron = yield* Effect.fromResult(Cron.parse(expression));
  const ingestRegions = yield* Ingest;
  const dispatch = yield* DispatchWorker;
  const ingestLock = yield* Semaphore.make(1);
  const ingest = ingestLock.withPermit(
    ingestRegions.poll(dispatch.wake).pipe(withJobTelemetry("ingest")),
  );

  if (yield* bootstrap) yield* dispatch.wake;

  const prune = yield* Retention;
  const schedule = <E>(
    job: string,
    tick: Effect.Effect<void, E>,
    cron: ReturnType<typeof Schedule.cron>,
  ) =>
    tick.pipe(
      Effect.catch((error) =>
        Effect.logError(`eBird ${job} tick failed`, error),
      ),
      Effect.schedule(cron),
      Effect.orDie,
      Effect.forkScoped,
    );
  yield* schedule("ingest", ingest, Schedule.cron(pollCron));
  yield* schedule(
    "retention",
    prune.pipe(withJobTelemetry("retention")),
    Schedule.cron("17 4 * * *"),
  );

  return { ingest };
});

export class Workers extends Context.Service<
  Workers,
  Effect.Success<typeof make>
>()("Workers") {}

export const WorkersLive = Layer.effect(Workers, make).pipe(
  Layer.provide(DispatchWorkerLive.pipe(Layer.provide(DispatchPassLive))),
  Layer.provide([IngestLive, RetentionLive]),
);
