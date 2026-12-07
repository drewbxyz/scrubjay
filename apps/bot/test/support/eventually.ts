import { Effect } from "effect";
import { vi } from "vitest";

export const eventually = (assertion: () => Promise<void> | void) =>
  Effect.promise(() => vi.waitFor(assertion));
