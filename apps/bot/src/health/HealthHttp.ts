import { Effect, Layer } from "effect";
import { HttpMiddleware, HttpRouter, HttpServerResponse } from "effect/http";
import { HealthCheck } from "./HealthCheck.ts";

export const healthRoute = HttpRouter.use((router) =>
  HealthCheck.use(({ check }) =>
    router.add(
      "GET",
      "/health",
      check.pipe(
        Effect.flatMap(({ body, status }) =>
          HttpServerResponse.json(body, { status }),
        ),
      ),
    ),
  ),
);

export const HealthHttpLive = HttpRouter.serve(healthRoute, {
  routerConfig: {
    caseSensitive: false,
    ignoreDuplicateSlashes: false,
    ignoreTrailingSlash: true,
    useSemicolonDelimiter: false,
  },
}).pipe(
  Layer.provide(
    Layer.succeed(HttpMiddleware.TracerDisabledWhen, ({ url }) =>
      /^\/health\/?(?:\?|$)/i.test(url),
    ),
  ),
);
