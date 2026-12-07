import { Predicate } from "effect";

export const UNKNOWN_CHANNEL = 10003;
const MISSING_ACCESS = 50001;
const MISSING_PERMISSIONS = 50013;

export function permanentSendErrorCode(err: unknown) {
  if (
    !Predicate.isTagged(err, "ErrorResponse") ||
    !Predicate.hasProperty(err, "data") ||
    !Predicate.hasProperty(err.data, "code")
  ) {
    return;
  }
  const { code } = err.data;
  if (
    code === UNKNOWN_CHANNEL ||
    code === MISSING_ACCESS ||
    code === MISSING_PERMISSIONS
  )
    return code;
}
