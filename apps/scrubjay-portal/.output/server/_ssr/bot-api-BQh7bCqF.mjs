import { c as array, h as object, l as boolean, m as number, n as number$1, o as _enum, v as string, x as datetime, y as unknown } from "../_libs/zod.mjs";
import { t as env } from "./env-Bdv3QFaW.mjs";
import { t as require_src } from "../_libs/opentelemetry__api.mjs";
//#region node_modules/.nitro/vite/services/ssr/assets/bot-api-BQh7bCqF.js
var import_src = require_src();
var pendingAlertsResponseSchema = object({ alerts: array(object({
	audioCount: number().int(),
	channelId: string(),
	comName: string(),
	county: string(),
	createdAt: datetime(),
	howMany: number().int(),
	isPrivate: boolean(),
	locationName: string(),
	locId: string(),
	obsDt: datetime(),
	photoCount: number().int(),
	recentlyConfirmed: boolean(),
	sciName: string(),
	speciesCode: string(),
	state: string(),
	subId: string(),
	videoCount: number().int()
})) });
/** Every non-2xx API response uses this envelope. */
var apiErrorSchema = object({ error: object({
	code: string(),
	details: unknown().optional(),
	message: string()
}) });
var paginationQuerySchema = object({
	limit: number$1().int().min(1).max(200).default(50),
	offset: number$1().int().min(0).default(0)
});
/** Discord snowflake id. */
var channelIdSchema = string().regex(/^\d{17,20}$/);
var deliveryStatusSchema = _enum([
	"sent",
	"failed",
	"expired",
	"suppressed"
]);
var deliverySchema = object({
	alertId: string(),
	channelId: string(),
	detail: string().nullable(),
	id: number().int(),
	kind: string(),
	sentAt: datetime().nullable(),
	status: deliveryStatusSchema
});
var listDeliveriesQuerySchema = paginationQuerySchema.extend({
	alertId: string().min(1).optional(),
	channelId: channelIdSchema.optional(),
	status: deliveryStatusSchema.optional()
});
var listDeliveriesResponseSchema = object({
	deliveries: array(deliverySchema),
	hasMore: boolean()
});
/** eBird subnational1 code: country-state, e.g. US-CA. */
var stateCodeSchema = string().regex(/^[A-Z]{2}-[A-Z0-9]{1,10}$/, "expected a code like US-CA");
var countiesResponseSchema = object({ counties: array(object({
	code: string().min(1),
	name: string().min(1)
})) });
var listFiltersResponseSchema = object({ filters: array(object({
	channelId: string().min(1),
	commonName: string().min(1)
})) });
object({ 
/**
* Matching against observations is exact and case-sensitive against the
* eBird common name (mirrors the 👎-reaction semantics), so a non-canonical
* value silently never matches (e.g. "verdin" never matches "Verdin").
* Clients should send the canonical eBird common name. Trimmed on add for
* hygiene; the delete path preserves whitespace so stored names remain
* deletable.
*/
commonName: string().trim().min(1) });
/**
* Add is an idempotent "ensure": `added` is true only when a row was actually
* inserted, false when the filter already existed (the insert was a no-op).
*/
var addFilterResponseSchema = object({ added: boolean() });
object({ commonName: string().min(1) });
var guildsResponseSchema = object({ guilds: array(object({
	channels: array(object({
		id: string().min(1),
		name: string()
	})),
	id: string().min(1),
	name: string()
})) });
var observationSchema = object({
	audioCount: number().int(),
	comName: string(),
	county: string(),
	countyCode: string(),
	createdAt: datetime(),
	howMany: number().int(),
	locationName: string(),
	locId: string(),
	obsDt: datetime(),
	obsReviewed: boolean(),
	obsValid: boolean(),
	photoCount: number().int(),
	sciName: string(),
	speciesCode: string(),
	state: string(),
	stateCode: string(),
	subId: string(),
	videoCount: number().int()
});
var listObservationsQuerySchema = paginationQuerySchema.extend({
	countyCode: string().min(1).optional(),
	/**
	* Filters by ingest time (`observations.createdAt`), not observation date
	* (`obsDt`). The boundary is exclusive — only rows created strictly after
	* `since` are returned. This is the ops-debugging axis (indexed) — use it to
	* page through recently ingested rows, not to window by when a bird was seen.
	*/
	since: datetime().optional(),
	speciesCode: string().min(1).optional(),
	stateCode: string().min(1).optional()
});
var listObservationsResponseSchema = object({
	hasMore: boolean(),
	observations: array(observationSchema)
});
var subscriptionSchema = object({
	active: boolean(),
	channelId: string().min(1),
	countyCode: string().min(1),
	lastUpdated: datetime(),
	stateCode: string().min(1)
});
var listSubscriptionsQuerySchema = object({
	channelId: channelIdSchema.optional(),
	stateCode: string().min(1).optional()
});
var listSubscriptionsResponseSchema = object({ subscriptions: array(subscriptionSchema) });
object({ regionCode: string().min(1) });
var createSubscriptionResponseSchema = object({ created: boolean() });
object({
	countyCode: string().min(1),
	stateCode: string().min(1)
}).extend({ active: boolean() });
/** PATCH returns the mutated row in the same wire shape as a list element. */
var updateSubscriptionResponseSchema = object({ subscription: subscriptionSchema });
var regionsResponseSchema = object({ regions: array(object({
	stateCode: string().min(1),
	subscriptions: array(subscriptionSchema)
})) });
var meter = import_src.metrics.getMeter("scrubjay-portal");
import_src.trace.getTracer("scrubjay-portal");
var BotApiError = class extends Error {
	status;
	code;
	details;
	constructor(status, code, message, details) {
		super(`${code}: ${message}`);
		this.status = status;
		this.code = code;
		this.details = details;
		this.name = "BotApiError";
	}
};
var requests = meter.createCounter("scrubjay_portal_bot_api_requests", {
	description: "Portal server -> bot API requests",
	unit: "{request}"
});
var duration = meter.createHistogram("scrubjay_portal_bot_api_duration", {
	description: "Portal server -> bot API request duration",
	unit: "ms"
});
function record(endpoint, method, status, startedAt) {
	const attributes = {
		endpoint,
		method,
		status
	};
	requests.add(1, attributes);
	duration.record(performance.now() - startedAt, attributes);
}
function toQuery(params) {
	const search = new URLSearchParams();
	for (const [key, value] of Object.entries(params)) if (value !== void 0) search.set(key, String(value));
	const encoded = search.toString();
	return encoded.length > 0 ? `?${encoded}` : "";
}
async function botApi(schema, req) {
	const { BOT_API_URL, SCRUBJAY_API_TOKEN } = env();
	const method = req.method ?? "GET";
	const startedAt = performance.now();
	let response;
	try {
		response = await fetch(new URL(req.path, BOT_API_URL), {
			body: req.body === void 0 ? void 0 : JSON.stringify(req.body),
			headers: {
				authorization: `Bearer ${SCRUBJAY_API_TOKEN}`,
				...req.body === void 0 ? {} : { "content-type": "application/json" }
			},
			method
		});
	} catch (cause) {
		record(req.endpoint, method, "network_error", startedAt);
		throw new BotApiError(502, "BOT_UNREACHABLE", "bot API is unreachable", cause);
	}
	record(req.endpoint, method, String(response.status), startedAt);
	if (!response.ok) {
		const payload = await response.json().catch(() => void 0);
		const parsed = apiErrorSchema.safeParse(payload);
		if (parsed.success) throw new BotApiError(response.status, parsed.data.error.code, parsed.data.error.message, parsed.data.error.details);
		throw new BotApiError(response.status, "UPSTREAM", `bot API returned ${response.status}`);
	}
	const body = schema.safeParse(await response.json().catch(() => void 0));
	if (!body.success) throw new BotApiError(502, "CONTRACT_MISMATCH", "bot API response failed contract validation");
	return body.data;
}
//#endregion
export { toQuery as _, createSubscriptionResponseSchema as a, listDeliveriesResponseSchema as c, listObservationsResponseSchema as d, listSubscriptionsQuerySchema as f, stateCodeSchema as g, regionsResponseSchema as h, countiesResponseSchema as i, listFiltersResponseSchema as l, pendingAlertsResponseSchema as m, botApi as n, guildsResponseSchema as o, listSubscriptionsResponseSchema as p, channelIdSchema as r, listDeliveriesQuerySchema as s, addFilterResponseSchema as t, listObservationsQuerySchema as u, updateSubscriptionResponseSchema as v };
