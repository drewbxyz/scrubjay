import { Effect, Metric } from "effect";
import { TestClock } from "effect/testing";
import { expect, it } from "vitest";
import { HealthState, HealthStateLive } from "../../src/health/HealthState.ts";

it("marks configured sources stale, tracks successes, and reports an empty source list", async () => {
  await Effect.runPromise(
    Effect.gen(function* () {
      const health = yield* HealthState;
      const freshness = Metric.snapshot.pipe(
        Effect.map((metrics) =>
          metrics.filter(
            (metric) => metric.id === "scrubjay.ingest.last_success_timestamp",
          ),
        ),
      );
      expect((yield* health.snapshot).ingest.noSources).toBe(false);

      yield* health.recordIngestTick(["US-CA", "US-OR"]);
      expect(yield* freshness).toMatchObject([
        { attributes: { region: "US-CA" }, state: { value: -1 } },
        { attributes: { region: "US-OR" }, state: { value: -1 } },
      ]);
      yield* TestClock.adjust("45 minutes");
      expect((yield* health.snapshot).ingest.regions["US-CA"]).toEqual({
        lastSuccessAt: null,
        stale: false,
      });

      yield* TestClock.adjust(1);
      yield* health.recordIngestSuccess("US-CA");
      expect(yield* freshness).toMatchObject([
        { attributes: { region: "US-CA" }, state: { value: 2700.001 } },
        { attributes: { region: "US-OR" }, state: { value: -1 } },
      ]);
      yield* health.recordDispatchTick;
      expect(yield* health.snapshot).toMatchObject({
        dispatch: { lastTickAt: "1970-01-01T00:45:00.001Z" },
        ingest: {
          regions: {
            "US-CA": {
              lastSuccessAt: "1970-01-01T00:45:00.001Z",
              stale: false,
            },
            "US-OR": { lastSuccessAt: null, stale: true },
          },
        },
      });

      yield* health.recordIngestTick([]);
      expect(yield* freshness).toEqual([]);
      expect((yield* health.snapshot).ingest).toMatchObject({
        noSources: true,
        regions: {},
        sources: [],
      });
      yield* health.recordIngestTick(["US-CA"]);
      expect(yield* freshness).toMatchObject([
        { attributes: { region: "US-CA" }, state: { value: 2700.001 } },
      ]);
    }).pipe(
      Effect.provide(HealthStateLive),
      Effect.provide(TestClock.layer()),
      Effect.provideService(Metric.MetricRegistry, new Map()),
    ),
  );
});
