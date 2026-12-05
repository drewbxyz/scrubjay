import { n as createServerFn } from "./ssr.mjs";
import { p as looseObject, v as string } from "../_libs/zod.mjs";
import { t as env } from "./env-Bdv3QFaW.mjs";
import { _ as toQuery, c as listDeliveriesResponseSchema, d as listObservationsResponseSchema, h as regionsResponseSchema, m as pendingAlertsResponseSchema, n as botApi, s as listDeliveriesQuerySchema, u as listObservationsQuerySchema } from "./bot-api-BQh7bCqF.mjs";
import { r as requireOperator, t as createServerRpc } from "./operators-BxNxRJ1O.mjs";
//#region node_modules/.nitro/vite/services/ssr/assets/ops-CCmJxzwQ.js
function fetchRegionsImpl() {
	return botApi(regionsResponseSchema, {
		endpoint: "regions.list",
		path: "/api/v1/regions"
	});
}
function listObservationsImpl(query) {
	return botApi(listObservationsResponseSchema, {
		endpoint: "observations.list",
		path: `/api/v1/observations${toQuery(query)}`
	});
}
function listDeliveriesImpl(query) {
	return botApi(listDeliveriesResponseSchema, {
		endpoint: "deliveries.list",
		path: `/api/v1/deliveries${toQuery(query)}`
	});
}
function fetchPendingAlertsImpl() {
	return botApi(pendingAlertsResponseSchema, {
		endpoint: "alerts.pending",
		path: "/api/v1/alerts/pending"
	});
}
var healthBodySchema = looseObject({ status: string() });
async function fetchBotHealthImpl() {
	try {
		const response = await fetch(new URL("/health", env().BOT_API_URL));
		const parsed = healthBodySchema.safeParse(await response.json().catch(() => void 0));
		return {
			ok: response.ok,
			status: parsed.success ? parsed.data.status : `http ${response.status}`
		};
	} catch {
		return {
			ok: false,
			status: "unreachable"
		};
	}
}
var fetchRegions_createServerFn_handler = createServerRpc({
	id: "2771bef8dbd097d79591c024ddccdb14a50debe38abcc60fb1cbde620db1d2c9",
	name: "fetchRegions",
	filename: "src/server/functions/ops.ts"
}, (opts) => fetchRegions.__executeServer(opts));
var fetchRegions = createServerFn({ method: "GET" }).handler(fetchRegions_createServerFn_handler, async () => {
	await requireOperator();
	return fetchRegionsImpl();
});
var listObservations_createServerFn_handler = createServerRpc({
	id: "cf77a15d493f9cb20a7d845c765d6dd9212d5e65774adc92d20383a46addd954",
	name: "listObservations",
	filename: "src/server/functions/ops.ts"
}, (opts) => listObservations.__executeServer(opts));
var listObservations = createServerFn({ method: "GET" }).validator(listObservationsQuerySchema).handler(listObservations_createServerFn_handler, async ({ data }) => {
	await requireOperator();
	return listObservationsImpl(data);
});
var listDeliveries_createServerFn_handler = createServerRpc({
	id: "aea09e92f58aff04f9463e3dfcdc8b0dfd71ac07780660493201ac77ac2256c6",
	name: "listDeliveries",
	filename: "src/server/functions/ops.ts"
}, (opts) => listDeliveries.__executeServer(opts));
var listDeliveries = createServerFn({ method: "GET" }).validator(listDeliveriesQuerySchema).handler(listDeliveries_createServerFn_handler, async ({ data }) => {
	await requireOperator();
	return listDeliveriesImpl(data);
});
var fetchPendingAlerts_createServerFn_handler = createServerRpc({
	id: "c7074f201e01ef6afd630f1cbd19799f40b82ce20d4fae87a3c3b4d452ecff17",
	name: "fetchPendingAlerts",
	filename: "src/server/functions/ops.ts"
}, (opts) => fetchPendingAlerts.__executeServer(opts));
var fetchPendingAlerts = createServerFn({ method: "GET" }).handler(fetchPendingAlerts_createServerFn_handler, async () => {
	await requireOperator();
	return fetchPendingAlertsImpl();
});
var fetchBotHealth_createServerFn_handler = createServerRpc({
	id: "8e3b20e4629dbd69c11b9660112461eccf33a1596f9835bde05031f93329828a",
	name: "fetchBotHealth",
	filename: "src/server/functions/ops.ts"
}, (opts) => fetchBotHealth.__executeServer(opts));
var fetchBotHealth = createServerFn({ method: "GET" }).handler(fetchBotHealth_createServerFn_handler, async () => {
	await requireOperator();
	return fetchBotHealthImpl();
});
//#endregion
export { fetchBotHealth_createServerFn_handler, fetchPendingAlerts_createServerFn_handler, fetchRegions_createServerFn_handler, listDeliveries_createServerFn_handler, listObservations_createServerFn_handler };
