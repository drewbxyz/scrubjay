import { Cause, Clock, Effect, Option } from "effect";
import {
  HttpRouter,
  HttpServerError,
  HttpServerRequest,
  HttpServerResponse,
} from "effect/http";
import { species } from "./data/species.ts";
import { isValidApiKey } from "./middleware/auth.ts";
import { createRateLimiter } from "./middleware/rate-limit.ts";
import { makeObservationRoutes } from "./routes/ebird.routes.ts";

export const routerConfig = {
  caseSensitive: false,
  decodeStaticPath: false,
  ignoreDuplicateSlashes: false,
  ignoreTrailingSlash: true,
  maxParamLength: Infinity,
  useSemicolonDelimiter: false,
};

const notablePath = "/v2/data/obs/:regionCode/recent/notable";
const taxonomyPath = "/v2/ref/taxonomy/ebird";
const snapshotPath = "/__test/snapshot/:snapshot";

export const AppLive = HttpRouter.use((router) =>
  Effect.gen(function* () {
    const allowRequest = createRateLimiter();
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
          if (!apiKey || !isValidApiKey(apiKey)) {
            return HttpServerResponse.jsonUnsafe(
              { error: apiKey ? "Invalid API key" : "API key required" },
              { status: 401 },
            );
          }
          if (!(yield* allowRequest(apiKey))) {
            return HttpServerResponse.jsonUnsafe(
              { error: "Rate limit exceeded" },
              { status: 429 },
            );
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
            return Effect.succeed(
              HttpServerResponse.jsonUnsafe(
                { error: "Endpoint not found" },
                { status: 404 },
              ),
            );
          }

          return Effect.logError(cause).pipe(
            Effect.as(
              HttpServerResponse.jsonUnsafe(
                { error: "Internal server error" },
                { status: 500 },
              ),
            ),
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
);
