import { Predicate } from "effect";

/**
 * Classification of a failed Discord send (spec §2). Permanent errors get a
 * 'failed' delivery row and are never retried; `channelGone` additionally
 * deactivates the channel's subscriptions. Everything else is transient:
 * no row is written, so the alert stays pending and retries next tick.
 */
type SendFailure =
  | { kind: "permanent"; code: number; channelGone: boolean }
  | { kind: "transient" };

const UNKNOWN_CHANNEL = 10003;
const MISSING_ACCESS = 50001;
const MISSING_PERMISSIONS = 50013;

export function classifySendError(err: unknown): SendFailure {
  if (
    !Predicate.hasProperty(err, "_tag") ||
    err._tag !== "ErrorResponse" ||
    !Predicate.hasProperty(err, "data") ||
    !Predicate.hasProperty(err.data, "code")
  ) {
    return { kind: "transient" };
  }

  const { code } = err.data;
  if (code === UNKNOWN_CHANNEL) {
    return { channelGone: true, code, kind: "permanent" };
  }
  if (code === MISSING_ACCESS || code === MISSING_PERMISSIONS) {
    return { channelGone: false, code, kind: "permanent" };
  }
  return { kind: "transient" };
}
