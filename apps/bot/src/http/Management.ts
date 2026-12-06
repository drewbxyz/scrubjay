import { timingSafeEqual } from "node:crypto";
import {
  ByteSize,
  Cause,
  Context,
  Data,
  Effect,
  Option,
  Redacted,
  Schema,
  SchemaIssue,
} from "effect";
import { HttpRouter, HttpServerError, HttpServerRequest, HttpServerResponse } from "effect/http";
import { Database } from "../db/Database.js";
import { AlertQueue } from "../dispatch/AlertQueue.js";
import {
  addChannelFilter,
  channelFilters,
  removeChannelFilter,
} from "../filters/Filters.js";
import {
  listSubscriptions,
  setSubscriptionActive,
  subscribe,
  unsubscribe,
} from "../subscriptions/Subscriptions.js";
import { Counties } from "./Counties.js";
import { listDeliveries, listObservations } from "./Ops.js";
import * as Wire from "./Schemas.js";

export class ManagementConfig extends Context.Service<ManagementConfig, {
  readonly token: Redacted.Redacted<string> | undefined;
}>()("ManagementConfig") {}

export class ManagementDiscord extends Context.Service<ManagementDiscord, {
  readonly isPostableChannel: (channelId: string) => Effect.Effect<boolean, unknown>;
  readonly listGuilds: Effect.Effect<{ readonly guilds: readonly Wire.Guild[] }, unknown>;
}>()("ManagementDiscord") {}

export class ManagementHealth extends Context.Service<ManagementHealth, {
  readonly check: Effect.Effect<{ readonly body: unknown; readonly status: number }, unknown>;
}>()("ManagementHealth") {}

export const managementRouterConfig = {
  caseSensitive: false,
  ignoreDuplicateSlashes: false,
  ignoreTrailingSlash: true,
  useSemicolonDelimiter: false,
};

const apiPrefix = "/api/v1";
const subscriptionPath = "/channels/:channelId/subscriptions";
const filterPath = "/channels/:channelId/filters";

class ApiFailure extends Data.TaggedError("ApiFailure")<{
  readonly status: number;
  readonly code: string;
  readonly message: string;
  readonly details?: unknown;
}> {}

const apiError = ({ code, details, message, status }: ApiFailure) =>
  HttpServerResponse.jsonUnsafe({ error: { code, details, message } }, { status });

const notFound = (message: string) => new ApiFailure({ code: "NOT_FOUND", message, status: 404 });

const formatIssue = SchemaIssue.makeFormatterStandardSchemaV1();
type ValidationDetails = {
  errors: string[];
  properties?: Record<string, ValidationDetails>;
  items?: Array<ValidationDetails | undefined>;
};

const validationFailure = ({ issue }: Schema.SchemaError) => {
  const details: ValidationDetails = { errors: [] };
  for (const { path, message } of formatIssue(issue).issues) {
    let node = details;
    for (const segment of path ?? []) {
      if (typeof segment === "number") {
        node.items ??= [];
        node = node.items[segment] ??= { errors: [] };
      } else {
        node.properties ??= Object.create(null);
        const properties = node.properties as Record<string, ValidationDetails>;
        node = properties[String(segment)] ??= { errors: [] };
      }
    }
    node.errors.push(message);
  }
  return new ApiFailure({ code: "VALIDATION", details, message: "Invalid request", status: 400 });
};

const decode = <S extends Schema.ConstraintDecoder<unknown, never>>(schema: S, input: unknown) =>
  Schema.decodeUnknownEffect(schema)(input, { errors: "all" }).pipe(
    Effect.mapError(validationFailure),
  );

const channel = HttpRouter.params.pipe(
  Effect.flatMap((params) => decode(Wire.ChannelPath, params)),
  Effect.map(({ channelId }) => channelId),
);

const query = <S extends Schema.ConstraintDecoder<unknown, never>>(schema: S) =>
  HttpServerRequest.ParsedSearchParams.pipe(
    Effect.flatMap((params) => decode(schema, params)),
  );

const ParsedBody = Context.Service<unknown>("ParsedManagementBody");
const body = <S extends Schema.ConstraintDecoder<unknown, never>>(schema: S) =>
  ParsedBody.pipe(Effect.flatMap((input) => decode(schema, input)));

const badJson = new ApiFailure({ code: "BAD_REQUEST", message: "Invalid JSON body", status: 400 });
const unsupportedCharset = new ApiFailure({
  code: "UNSUPPORTED_MEDIA_TYPE",
  message: "Unsupported JSON charset",
  status: 415,
});

const parseBody = (request: HttpServerRequest.HttpServerRequest) => {
  const [contentType, ...parameters] = (request.headers["content-type"] ?? "").toLowerCase().split(";");
  if (contentType?.trim() !== "application/json") return Effect.succeed(undefined);
  const charset = parameters.find((value) => value.trim().startsWith("charset="))?.split("=")[1];
  if (charset && !/^"?utf-8"?$/.test(charset.trim())) return Effect.fail(unsupportedCharset);

  return request.text.pipe(
    Effect.provideService(HttpServerRequest.MaxBodySize, ByteSize.kibibytes(100)),
    Effect.mapError((error) => error.reason._tag === "RequestParseError" && error.reason.reason === "BodyTooLarge"
      ? new ApiFailure({ code: "PAYLOAD_TOO_LARGE", message: "Request entity too large", status: 413 })
      : badJson),
    Effect.flatMap((text) => {
      if (!text) return Effect.succeed({});
      if (!/^\s*(?:\{|\[)/.test(text)) return Effect.fail(badJson);
      return Effect.try({ try: () => JSON.parse(text) as unknown, catch: () => badJson });
    }),
  );
};

const withApiErrors = <E, R>(handler: Effect.Effect<HttpServerResponse.HttpServerResponse, E, R>) =>
  Effect.catchCause(handler, (cause) => {
    if (Cause.hasInterruptsOnly(cause)) return Effect.interrupt;
    const failure = Option.getOrUndefined(Cause.findErrorOption(cause));
    if (failure instanceof ApiFailure) return Effect.succeed(apiError(failure));

    return Effect.logError("Management HTTP request failed", cause).pipe(
      Effect.as(apiError(new ApiFailure({
        code: "INTERNAL",
        message: "Internal server error",
        status: 500,
      }))),
    );
  });

const matchesToken = (authorization: string | undefined, secret: Buffer) => {
  const [type, token] = authorization?.split(" ") ?? [];
  if (type !== "Bearer" || !token) return false;
  const presented = Buffer.from(token);
  return presented.length === secret.length && timingSafeEqual(presented, secret);
};

const unauthorized = new ApiFailure({ code: "UNAUTHORIZED", message: "Unauthorized", status: 401 });

const invalidRegion = ({ message }: { message: string }) =>
  Effect.fail(new ApiFailure({ code: "INVALID_REGION", message, status: 400 }));

const missingSubscription = notFound("No subscription at that key");

export const ManagementRoutes = HttpRouter.use((router) =>
  Effect.gen(function* () {
    const { token } = yield* ManagementConfig;
    const health = yield* ManagementHealth;

    yield* router.add("GET", "/health", health.check.pipe(
      Effect.flatMap(({ body, status }) => HttpServerResponse.json(body, { status })),
    ));

    if (token === undefined) return;

    const secret = Buffer.from(Redacted.value(token));
    const database = yield* Database;
    const queue = yield* AlertQueue;
    const discord = yield* ManagementDiscord;
    const counties = yield* Counties;

    // Every registered operator handler goes through this guard. The only
    // public resource is the health probe registered above.
    const operator = <E, R>(
      method: "GET" | "POST" | "PATCH" | "DELETE",
      path: `/${string}`,
      handler: Effect.Effect<HttpServerResponse.HttpServerResponse, E, R>,
    ) => HttpRouter.route(method, `${apiPrefix}${path}`, (request) =>
      withApiErrors(Effect.gen(function* () {
        const parsed = yield* parseBody(request);
        if (!matchesToken(request.headers.authorization, secret)) return yield* unauthorized;
        return yield* handler.pipe(
          Effect.provideService(ParsedBody, parsed),
          Effect.provideService(Database, database),
        );
      })),
    );

    yield* router.addGlobalMiddleware((handler) => Effect.catch(handler, (error) => {
      if (!(error instanceof HttpServerError.HttpServerError) || error.reason._tag !== "RouteNotFound") {
        return Effect.fail(error);
      }
      const request = error.reason.request;
      if (!request.url.toLowerCase().startsWith("/api/")) return Effect.fail(error);
      return withApiErrors(Effect.gen(function* () {
        yield* parseBody(request);
        return yield* notFound(`Cannot ${request.method} ${request.url}`);
      }));
    }));

    yield* router.addAll([
      operator("GET", "/subscriptions", Effect.gen(function* () {
        const filters = yield* query(Wire.ListSubscriptionsQuery);
        const subscriptions = yield* listSubscriptions(filters);
        return yield* HttpServerResponse.schemaJson(Wire.ListSubscriptionsResponse)({ subscriptions });
      })),
      operator("POST", subscriptionPath, Effect.gen(function* () {
        const channelId = yield* channel;
        const { regionCode } = yield* body(Wire.CreateSubscriptionBody);
        if (!(yield* discord.isPostableChannel(channelId))) {
          return yield* new ApiFailure({
            code: "INVALID_CHANNEL",
            message: "Channel not found or the bot cannot post to it",
            status: 400,
          });
        }
        const created = yield* subscribe(channelId, regionCode).pipe(
          Effect.catchTag("InvalidRegionError", invalidRegion),
        );
        return yield* HttpServerResponse.schemaJson(Wire.CreatedSubscriptionResponse)({ created });
      })),
      operator("PATCH", subscriptionPath, Effect.gen(function* () {
        const channelId = yield* channel;
        const { active, ...region } = yield* body(Wire.UpdateSubscriptionBody);
        const subscription = yield* setSubscriptionActive({ channelId, ...region }, active);
        if (!subscription) return yield* missingSubscription;
        return yield* HttpServerResponse.schemaJson(Wire.UpdatedSubscriptionResponse)({ subscription });
      })),
      operator("DELETE", subscriptionPath, Effect.gen(function* () {
        const channelId = yield* channel;
        const { countyCode, stateCode } = yield* query(Wire.SubscriptionKey);
        const regionCode = countyCode === "*" ? stateCode : countyCode;
        const existed = yield* unsubscribe(channelId, regionCode).pipe(
          Effect.catchTag("InvalidRegionError", invalidRegion),
        );
        if (!existed) return yield* missingSubscription;
        return yield* HttpServerResponse.schemaJson(Wire.DeletedResponse)({ deleted: true });
      })),
      operator("GET", filterPath, Effect.gen(function* () {
        const channelId = yield* channel;
        const filters = yield* channelFilters(channelId);
        return yield* HttpServerResponse.schemaJson(Wire.ListFiltersResponse)({ filters });
      })),
      operator("POST", filterPath, Effect.gen(function* () {
        const channelId = yield* channel;
        const { commonName } = yield* body(Wire.AddFilterBody);
        const added = yield* addChannelFilter(channelId, commonName);
        return yield* HttpServerResponse.schemaJson(Wire.AddedFilterResponse)({ added });
      })),
      operator("DELETE", filterPath, Effect.gen(function* () {
        const channelId = yield* channel;
        const { commonName } = yield* query(Wire.DeleteFilterQuery);
        const existed = yield* removeChannelFilter(channelId, commonName);
        if (!existed) return yield* notFound("No such filter on that channel");
        return yield* HttpServerResponse.schemaJson(Wire.DeletedResponse)({ deleted: true });
      })),
      operator("GET", "/regions", Effect.gen(function* () {
        const subscriptions = yield* listSubscriptions();
        const byState = new Map<string, typeof subscriptions>();
        for (const subscription of subscriptions) {
          const bucket = byState.get(subscription.stateCode) ?? [];
          bucket.push(subscription);
          byState.set(subscription.stateCode, bucket);
        }
        const regions = [...byState.entries()]
          .sort(([a], [b]) => a.localeCompare(b))
          .map(([stateCode, subscriptions]) => ({ stateCode, subscriptions }));
        return yield* HttpServerResponse.schemaJson(Wire.RegionsResponse)({ regions });
      })),
      operator("GET", "/observations", Effect.gen(function* () {
        const filters = yield* query(Wire.ListObservationsQuery);
        return yield* listObservations(filters).pipe(
          Effect.flatMap(HttpServerResponse.schemaJson(Wire.ListObservationsResponse)),
        );
      })),
      operator("GET", "/deliveries", Effect.gen(function* () {
        const filters = yield* query(Wire.ListDeliveriesQuery);
        return yield* listDeliveries(filters).pipe(
          Effect.flatMap(HttpServerResponse.schemaJson(Wire.ListDeliveriesResponse)),
        );
      })),
      operator("GET", "/alerts/pending", Effect.gen(function* () {
        const alerts = yield* queue.pendingEBirdAlerts();
        return yield* HttpServerResponse.schemaJson(Wire.PendingAlertsResponse)({ alerts });
      })),
      operator("GET", "/guilds", discord.listGuilds.pipe(
        Effect.flatMap(HttpServerResponse.schemaJson(Wire.GuildsResponse)),
      )),
      operator("GET", "/ebird/regions/:stateCode/counties", Effect.gen(function* () {
        const { stateCode } = yield* HttpRouter.params.pipe(
          Effect.flatMap((params) => decode(Wire.CountyPath, params)),
        );
        const rows = yield* counties.list(stateCode).pipe(
          Effect.mapError(({ message }) => new ApiFailure({
            code: "UPSTREAM", message, status: 502,
          })),
        );
        return yield* HttpServerResponse.schemaJson(Wire.CountiesResponse)({ counties: rows });
      })),
    ]);
  }),
);

export const serveManagement = (options?: {
  readonly disableListenLog?: boolean;
  readonly disableLogger?: boolean;
}) => HttpRouter.serve(ManagementRoutes, { ...options, routerConfig: managementRouterConfig });
