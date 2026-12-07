import { Duration, Effect, Exit, Metric } from "effect";

function latency(name: string, description: string) {
  const histogram = Metric.histogram(name, {
    attributes: { unit: "ms" },
    boundaries: [
      5, 10, 25, 50, 75, 100, 250, 500, 750, 1000, 2500, 5000, 10000,
    ],
    description,
  });
  return (attributes: Record<string, string>) =>
    Effect.trackDuration(
      Metric.withAttributes(histogram, attributes),
      Duration.toMillis,
    );
}

const jobDuration = latency("scrubjay.job.duration", "Job run duration");
const jobRuns = Metric.counter("scrubjay.job.runs", {
  description: "Job runs by outcome",
});

export const withJobTelemetry =
  (job: string) =>
  <A, E, R>(effect: Effect.Effect<A, E, R>): Effect.Effect<A, E, R> =>
    effect.pipe(
      jobDuration({ job_name: job }),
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

const commandDuration = latency(
  "scrubjay.command.duration",
  "Discord interaction handler latency",
);
const errors = Metric.counter("scrubjay.command.errors", {
  description: "Discord interaction handler failures",
});

export const withCommandTelemetry =
  (command: string) =>
  <A, E, R>(effect: Effect.Effect<A, E, R>) =>
    effect.pipe(
      commandDuration({ command }),
      Effect.onError(() =>
        Metric.update(Metric.withAttributes(errors, { command }), 1),
      ),
      Effect.withSpan(command, {
        attributes: { "discord.command": command },
        kind: "server",
      }),
    );
