import { Clock, Effect, Metric } from "effect";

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
    Effect.gen(function* () {
      const started = yield* Clock.currentTimeNanos;
      return yield* effect.pipe(
        Effect.onExit((exit) =>
          Effect.gen(function* () {
            const finished = yield* Clock.currentTimeNanos;
            const status = exit._tag === "Success" ? "ok" : "error";
            yield* Metric.update(
              Metric.withAttributes(duration, { command, status }),
              Number(finished - started) / 1_000_000,
            );
            if (status === "error") {
              yield* Metric.update(
                Metric.withAttributes(errors, { command }),
                1,
              );
            }
          }),
        ),
      );
    }).pipe(
      Effect.withSpan(command, {
        attributes: { "discord.command": command },
        kind: "server",
      }),
    );
