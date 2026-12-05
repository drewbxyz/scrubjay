import { c as lazyRouteComponent, l as createFileRoute } from "./_libs/@tanstack/react-router+[...].mjs";
import { i as listDeliveries, n as fetchPendingAlerts, r as fetchRegions, t as fetchBotHealth } from "./_ssr/ops--3LhFwoV.mjs";
//#region node_modules/.nitro/vite/services/ssr/assets/_authed-XgocZPgM.js
var $$splitComponentImporter = () => import("./_authed-BI1NhiT9.mjs");
var Route = createFileRoute("/_authed/")({
	component: lazyRouteComponent($$splitComponentImporter, "component"),
	loader: async () => {
		const [health, regions, pending, failures] = await Promise.all([
			fetchBotHealth(),
			fetchRegions(),
			fetchPendingAlerts(),
			listDeliveries({ data: {
				limit: 10,
				offset: 0,
				status: "failed"
			} })
		]);
		return {
			failures,
			health,
			pending,
			regions
		};
	}
});
//#endregion
export { Route as t };
