import { c as lazyRouteComponent, l as createFileRoute } from "../_libs/@tanstack/react-router+[...].mjs";
import { i as listSubscriptions } from "./subscriptions-BQk2DWD2.mjs";
import { t as fetchGuilds } from "./guilds-BqJ6I951.mjs";
//#region node_modules/.nitro/vite/services/ssr/assets/channels-V9opSGeo.js
var $$splitComponentImporter = () => import("./channels-BtEgzfDx.mjs");
var Route = createFileRoute("/_authed/channels/")({
	component: lazyRouteComponent($$splitComponentImporter, "component"),
	loader: async () => {
		const [guilds, subscriptions] = await Promise.all([fetchGuilds(), listSubscriptions({ data: {} })]);
		return {
			guilds,
			subscriptions
		};
	}
});
//#endregion
export { Route as t };
