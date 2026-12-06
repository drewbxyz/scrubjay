import { Clock, Effect, Metric } from "effect";

const duration = Metric.histogram("scrubjay.job.duration", {
  attributes: { unit: "ms" },
  boundaries: [5, 10, 25, 50, 75, 100, 250, 500, 750, 1000, 2500, 5000, 10000],
  description: "Job run duration",
});
const runs = Metric.counter("scrubjay.job.runs", {
  description: "Job runs by outcome",
});

export const withJobTelemetry = (job: string) =>
  <A, E, R>(effect: Effect.Effect<A, E, R>): Effect.Effect<A, E, R> =>
    Effect.gen(function* () {
      const started = yield* Clock.currentTimeNanos;
      return yield* effect.pipe(
        Effect.onExit((exit) =>
          Effect.gen(function* () {
            const finished = yield* Clock.currentTimeNanos;
            const attributes = {
              job_name: job,
              status: exit._tag === "Success" ? "ok" : "error",
            };
            yield* Metric.update(
              Metric.withAttributes(duration, attributes),
              Number(finished - started) / 1_000_000,
            );
            yield* Metric.update(Metric.withAttributes(runs, attributes), 1);
          }),
        ),
      );
    }).pipe(Effect.withSpan(`job ${job}`));
