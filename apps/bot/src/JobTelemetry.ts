import { Duration, Effect, Exit, Metric } from "effect";

const duration = Metric.histogram("scrubjay.job.duration", {
  attributes: { unit: "ms" },
  boundaries: [5, 10, 25, 50, 75, 100, 250, 500, 750, 1000, 2500, 5000, 10000],
  description: "Job run duration",
});
export const jobRuns = Metric.counter("scrubjay.job.runs", {
  description: "Job runs by outcome",
});

export const withJobTelemetry =
  (job: string) =>
  <A, E, R>(effect: Effect.Effect<A, E, R>): Effect.Effect<A, E, R> =>
    effect.pipe(
      Effect.trackDuration(
        Metric.withAttributes(duration, { job_name: job }),
        Duration.toMillis,
      ),
      Effect.onExit((exit) =>
        Metric.update(
          Metric.withAttributes(jobRuns, {
            job_name: job,
            status: Exit.isSuccess(exit) ? "ok" : "error",
          }),
          1,
        ),
      ),
      Effect.withSpan(`job ${job}`),
    );
