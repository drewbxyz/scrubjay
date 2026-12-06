import { Effect } from "effect";
import { TestClock } from "effect/testing";
import { expect, it } from "vitest";
import { HealthState, HealthStateLive } from "../../src/health/HealthState.ts";

it("marks configured sources stale, tracks successes, and reports an empty source list", async () => {
  await Effect.runPromise(
    Effect.gen(function* () {
      const health = yield* HealthState;
      expect((yield* health.snapshot).ingest.noSources).toBe(false);

      yield* health.recordIngestTick(["US-CA", "US-OR"]);
      yield* TestClock.adjust("45 minutes");
      expect((yield* health.snapshot).ingest.regions["US-CA"]).toEqual({
        lastSuccessAt: null,
        stale: false,
      });

      yield* TestClock.adjust(1);
      yield* health.recordIngestSuccess("US-CA");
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
      expect((yield* health.snapshot).ingest).toMatchObject({
        noSources: true,
        regions: {},
        sources: [],
      });
    }).pipe(Effect.provide(HealthStateLive), Effect.provide(TestClock.layer())),
  );
});
