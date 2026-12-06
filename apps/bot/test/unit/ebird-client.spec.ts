import { EBirdClient } from "@scrubjay/ebird/EBirdClient";
import { ConfigProvider, Effect } from "effect";
import { expect, it, vi } from "vitest";
import { observation } from "../support/ebird.ts";

it("returns every row in order, including the input and decode error for malformed rows", async () => {
  const malformed = { subId: "incomplete" };
  const fetch = vi
    .spyOn(globalThis, "fetch")
    .mockResolvedValue(
      Response.json([observation("first"), malformed, observation("last")]),
    );
  try {
    const rows = await Effect.runPromise(
      EBirdClient.use((client) => client.recentNotable("US-CA")).pipe(
        Effect.provide(EBirdClient.layer),
        Effect.provide(
          ConfigProvider.layer(
            ConfigProvider.fromUnknown({ EBIRD_TOKEN: "fixture" }),
          ),
        ),
      ),
    );
    expect(rows).toMatchObject([
      { _tag: "Success", success: { subId: "first" } },
      {
        _tag: "Failure",
        failure: { error: expect.any(Error), input: malformed },
      },
      { _tag: "Success", success: { subId: "last" } },
    ]);
  } finally {
    fetch.mockRestore();
  }
});
