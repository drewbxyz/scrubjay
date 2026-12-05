import { c as lazyRouteComponent, l as createFileRoute } from "../_libs/@tanstack/react-router+[...].mjs";
import { h as object, n as number, o as _enum, v as string } from "../_libs/zod.mjs";
import { i as listDeliveries, n as fetchPendingAlerts } from "./ops--3LhFwoV.mjs";
//#region node_modules/.nitro/vite/services/ssr/assets/deliveries-BEPu5jr2.js
var $$splitComponentImporter = () => import("./deliveries-B6X69dyG.mjs");
var searchSchema = object({
	alertId: string().optional(),
	channelId: string().optional(),
	offset: number().int().min(0).default(0),
	status: _enum([
		"sent",
		"failed",
		"expired",
		"suppressed"
	]).optional()
});
var Route = createFileRoute("/_authed/deliveries")({
	component: lazyRouteComponent($$splitComponentImporter, "component"),
	loader: async ({ deps }) => {
		const [deliveries, pending] = await Promise.all([listDeliveries({ data: {
			alertId: deps.alertId || void 0,
			channelId: deps.channelId || void 0,
			limit: 50,
			offset: deps.offset,
			status: deps.status
		} }), fetchPendingAlerts()]);
		return {
			deliveries,
			pending
		};
	},
	loaderDeps: ({ search }) => search,
	validateSearch: searchSchema
});
//#endregion
export { Route as t };
