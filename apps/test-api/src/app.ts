import { Cause, Clock, Effect, Layer, Option } from "effect";
import {
  FindMyWay,
  HttpRouter,
  HttpServerError,
  HttpServerRequest,
  HttpServerResponse,
} from "effect/http";
import { RateLimiter } from "effect/persistence";
import { species } from "./data/species.ts";
import { errorResponse } from "./response.ts";
import { makeObservationRoutes } from "./routes/ebird.routes.ts";

export const routerConfig = {
  ...FindMyWay.strictConfig,
  caseSensitive: false,
  ignoreTrailingSlash: true,
  maxParamLength: Infinity,
};

const apiKeys = new Set(["test-api-key", "dev-key-123"]);
const notablePath = "/v2/data/obs/:regionCode/recent/notable";
const taxonomyPath = "/v2/ref/taxonomy/ebird";
const snapshotPath = "/__test/snapshot/:snapshot";

export const AppLive = HttpRouter.use((router) =>
  Effect.gen(function* () {
    const limiter = yield* RateLimiter.make;
    const { recentNotable, selectSnapshot } = yield* makeObservationRoutes;

    yield* router.addGlobalMiddleware((handle) =>
      Effect.gen(function* () {
        const request = yield* HttpServerRequest.HttpServerRequest;

        const pathname = new URL(request.url, "http://localhost").pathname;
        if (
          (/^\/v2(?:\/|$)/i.test(pathname) &&
            pathname.toLowerCase().replace(/\/$/, "") !== taxonomyPath) ||
          /^\/__test(?:\/|$)/i.test(pathname)
        ) {
          const apiKey = request.headers["x-ebirdapitoken"];
          if (!apiKey || !apiKeys.has(apiKey)) {
            return errorResponse(
              401,
              apiKey ? "Invalid API key" : "API key required",
            );
          }
          // The last millisecond of the 24-hour window still belongs to this quota.
          const allowed = yield* Effect.isSuccess(
            limiter.consume({
              key: apiKey,
              limit: 10_000,
              window: 86_400_001,
            }),
          );
          if (!allowed) {
            return errorResponse(429, "Rate limit exceeded");
          }
        }

        return yield* handle;
      }).pipe(
        Effect.catchCause((cause) => {
          if (Cause.hasInterruptsOnly(cause)) {
            return Effect.failCause(cause);
          }

          const error = Cause.findErrorOption(cause);
          if (
            Option.isSome(error) &&
            error.value instanceof HttpServerError.HttpServerError &&
            error.value.reason._tag === "RouteNotFound"
          ) {
            return Effect.succeed(errorResponse(404, "Endpoint not found"));
          }

          return Effect.logError(cause).pipe(
            Effect.as(errorResponse(500, "Internal server error")),
          );
        }),
      ),
    );

    yield* router.add(
      "GET",
      "/health",
      Effect.map(Clock.currentTimeMillis, (now) =>
        HttpServerResponse.jsonUnsafe({
          status: "ok",
          timestamp: new Date(now).toISOString(),
        }),
      ),
    );
    yield* router.add(
      "GET",
      "/",
      HttpServerResponse.jsonUnsafe({
        endpoints: [
          "GET /v2/data/obs/{regionCode}/recent/notable",
          "GET /v2/ref/taxonomy/ebird",
        ],
        message: "Mock API Server for Development",
        version: "2.0",
      }),
    );
    yield* router.add("GET", notablePath, recentNotable);
    yield* router.add(
      "GET",
      taxonomyPath,
      HttpServerResponse.jsonUnsafe(
        Object.entries(species).map(([speciesCode, taxon]) => ({
          ...taxon,
          category: "species",
          speciesCode,
        })),
      ),
    );
    yield* router.add("POST", snapshotPath, selectSnapshot);

    const optionsResponse = HttpServerResponse.text("GET,HEAD", {
      contentType: "text/html; charset=utf-8",
      headers: { allow: "GET,HEAD" },
    });
    for (const path of ["/", "/health", notablePath, taxonomyPath] as const) {
      yield* router.add("OPTIONS", path, optionsResponse);
    }
  }),
).pipe(Layer.provide(RateLimiter.layerStoreMemory));
