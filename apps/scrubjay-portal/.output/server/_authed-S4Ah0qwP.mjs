import { c as lazyRouteComponent, l as createFileRoute, m as redirect } from "./_libs/@tanstack/react-router+[...].mjs";
import { n as createServerFn } from "./_ssr/ssr.mjs";
import { t as createSsrRpc } from "./_ssr/createSsrRpc-C0Mfoaa2.mjs";
//#region node_modules/.nitro/vite/services/ssr/assets/_authed-S4Ah0qwP.js
var getSessionUser = createServerFn({ method: "GET" }).handler(createSsrRpc("7fc98e5772606e6079ab3b0d3bd94157476099de6eac2ae5d5d7ad55283701d4"));
var $$splitComponentImporter = () => import("./_authed-DLZS-TqO.mjs");
var Route = createFileRoute("/_authed")({
	beforeLoad: async () => {
		const user = await getSessionUser();
		if (user.status === "anonymous") throw redirect({ to: "/login" });
		if (user.status === "forbidden") throw redirect({ to: "/forbidden" });
		return { user };
	},
	component: lazyRouteComponent($$splitComponentImporter, "component")
});
//#endregion
export { Route as t };
