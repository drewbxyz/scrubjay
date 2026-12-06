import { Clock, Effect } from "effect";

const windowMs = 24 * 60 * 60 * 1000;
const maxRequests = 10_000;

export function createRateLimiter() {
  const rateLimits = new Map<string, { count: number; resetTime: number }>();

  return (apiKey: string) =>
    Effect.map(Clock.currentTimeMillis, (now) => {
      const window = rateLimits.get(apiKey);
      if (!window || now > window.resetTime) {
        rateLimits.set(apiKey, { count: 1, resetTime: now + windowMs });
        return true;
      }

      if (window.count >= maxRequests) {
        return false;
      }

      window.count++;
      return true;
    });
}
