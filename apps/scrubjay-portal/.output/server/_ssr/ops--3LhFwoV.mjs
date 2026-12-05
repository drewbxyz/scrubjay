import { n as createServerFn } from "./ssr.mjs";
import { t as createSsrRpc } from "./createSsrRpc-C0Mfoaa2.mjs";
import { p as looseObject, v as string } from "../_libs/zod.mjs";
import "./env-Bdv3QFaW.mjs";
import { s as listDeliveriesQuerySchema, u as listObservationsQuerySchema } from "./bot-api-BQh7bCqF.mjs";
//#region node_modules/.nitro/vite/services/ssr/assets/ops--3LhFwoV.js
looseObject({ status: string() });
var fetchRegions = createServerFn({ method: "GET" }).handler(createSsrRpc("2771bef8dbd097d79591c024ddccdb14a50debe38abcc60fb1cbde620db1d2c9"));
var listObservations = createServerFn({ method: "GET" }).validator(listObservationsQuerySchema).handler(createSsrRpc("cf77a15d493f9cb20a7d845c765d6dd9212d5e65774adc92d20383a46addd954"));
var listDeliveries = createServerFn({ method: "GET" }).validator(listDeliveriesQuerySchema).handler(createSsrRpc("aea09e92f58aff04f9463e3dfcdc8b0dfd71ac07780660493201ac77ac2256c6"));
var fetchPendingAlerts = createServerFn({ method: "GET" }).handler(createSsrRpc("c7074f201e01ef6afd630f1cbd19799f40b82ce20d4fae87a3c3b4d452ecff17"));
var fetchBotHealth = createServerFn({ method: "GET" }).handler(createSsrRpc("8e3b20e4629dbd69c11b9660112461eccf33a1596f9835bde05031f93329828a"));
//#endregion
export { listObservations as a, listDeliveries as i, fetchPendingAlerts as n, fetchRegions as r, fetchBotHealth as t };
