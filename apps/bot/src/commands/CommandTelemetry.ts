import { Duration, Effect, Metric } from "effect";

const duration = Metric.histogram("scrubjay.command.duration", {
  attributes: { unit: "ms" },
  boundaries: [5, 10, 25, 50, 75, 100, 250, 500, 750, 1000, 2500, 5000, 10000],
  description: "Discord interaction handler latency",
});
const errors = Metric.counter("scrubjay.command.errors", {
  description: "Discord interaction handler failures",
});

export const withCommandTelemetry =
  (command: string) =>
  <A, E, R>(effect: Effect.Effect<A, E, R>) =>
    effect.pipe(
      Effect.trackDuration(
        Metric.withAttributes(duration, { command }),
        Duration.toMillis,
      ),
      Effect.onError(() =>
        Metric.update(Metric.withAttributes(errors, { command }), 1),
      ),
      Effect.withSpan(command, {
        attributes: { "discord.command": command },
        kind: "server",
      }),
    );
