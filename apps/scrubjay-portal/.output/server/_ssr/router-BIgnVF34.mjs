import { M as require_jsx_runtime } from "../_libs/@base-ui/react+[...].mjs";
import { c as lazyRouteComponent, i as HeadContent, l as createFileRoute, o as createRouter, r as Scripts, s as Outlet, u as createRootRoute } from "../_libs/@tanstack/react-router+[...].mjs";
import { t as Route$5 } from "../_authed-XgocZPgM.mjs";
import { t as Route$6 } from "../_authed-S4Ah0qwP.mjs";
import { t as Route$7 } from "../_channelId-DdxqTZrh.mjs";
import { a as CircleCheck, i as Info, n as OctagonX, r as LoaderCircle, t as TriangleAlert } from "../_libs/lucide-react.mjs";
import { t as Toaster } from "../_libs/sonner.mjs";
import { t as Route$8 } from "./channels-V9opSGeo.mjs";
import { t as Route$9 } from "./deliveries-BEPu5jr2.mjs";
import { E as sql } from "../_libs/drizzle-orm.mjs";
import { n as getDb, t as getAuth } from "./auth-Bpg-n7pj.mjs";
import { t as Route$10 } from "./observations-CboDEojY.mjs";
import { t as z } from "../_libs/next-themes.mjs";
//#region node_modules/.nitro/vite/services/ssr/assets/router-BIgnVF34.js
var import_jsx_runtime = require_jsx_runtime();
var Toaster$1 = ({ ...props }) => {
	const { theme = "system" } = z();
	return /* @__PURE__ */ (0, import_jsx_runtime.jsx)(Toaster, {
		theme,
		className: "toaster group",
		icons: {
			success: /* @__PURE__ */ (0, import_jsx_runtime.jsx)(CircleCheck, { className: "size-4" }),
			info: /* @__PURE__ */ (0, import_jsx_runtime.jsx)(Info, { className: "size-4" }),
			warning: /* @__PURE__ */ (0, import_jsx_runtime.jsx)(TriangleAlert, { className: "size-4" }),
			error: /* @__PURE__ */ (0, import_jsx_runtime.jsx)(OctagonX, { className: "size-4" }),
			loading: /* @__PURE__ */ (0, import_jsx_runtime.jsx)(LoaderCircle, { className: "size-4 animate-spin" })
		},
		style: {
			"--normal-bg": "var(--popover)",
			"--normal-text": "var(--popover-foreground)",
			"--normal-border": "var(--border)",
			"--border-radius": "var(--radius)"
		},
		toastOptions: { classNames: { toast: "cn-toast" } },
		...props
	});
};
var app_default = "/assets/app-DicnWIvI.css";
var Route$4 = createRootRoute({
	component: RootComponent,
	head: () => ({
		links: [{
			href: app_default,
			rel: "stylesheet"
		}],
		meta: [
			{ charSet: "utf-8" },
			{
				content: "width=device-width, initial-scale=1",
				name: "viewport"
			},
			{ title: "ScrubJay Portal" }
		]
	})
});
function RootComponent() {
	return /* @__PURE__ */ (0, import_jsx_runtime.jsx)(RootDocument, { children: /* @__PURE__ */ (0, import_jsx_runtime.jsx)(Outlet, {}) });
}
function RootDocument({ children }) {
	return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("html", {
		lang: "en",
		children: [/* @__PURE__ */ (0, import_jsx_runtime.jsx)("head", { children: /* @__PURE__ */ (0, import_jsx_runtime.jsx)(HeadContent, {}) }), /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("body", {
			className: "min-h-screen bg-neutral-950 text-neutral-100",
			children: [
				children,
				/* @__PURE__ */ (0, import_jsx_runtime.jsx)(Toaster$1, {}),
				/* @__PURE__ */ (0, import_jsx_runtime.jsx)(Scripts, {})
			]
		})]
	});
}
var $$splitComponentImporter$1 = () => import("./login-BYmMI6uX.mjs");
var Route$3 = createFileRoute("/login")({ component: lazyRouteComponent($$splitComponentImporter$1, "component") });
var $$splitComponentImporter = () => import("./forbidden-DpbpIZrA.mjs");
var Route$2 = createFileRoute("/forbidden")({ component: lazyRouteComponent($$splitComponentImporter, "component") });
var HEALTH_QUERY_TIMEOUT_MS = 4e3;
var Route$1 = createFileRoute("/api/health")({ server: { handlers: { GET: async () => {
	const probe = Promise.resolve(getDb().execute(sql`select 1`));
	probe.catch(() => {});
	let timer;
	try {
		await Promise.race([probe, new Promise((_, reject) => {
			timer = setTimeout(() => reject(/* @__PURE__ */ new Error("health check query timed out")), HEALTH_QUERY_TIMEOUT_MS);
		})]);
		return Response.json({ status: "ok" });
	} catch {
		return Response.json({ status: "unavailable" }, { status: 503 });
	} finally {
		clearTimeout(timer);
	}
} } } });
var Route = createFileRoute("/api/auth/$")({ server: { handlers: {
	GET: ({ request }) => getAuth().handler(request),
	POST: ({ request }) => getAuth().handler(request)
} } });
var LoginRoute = Route$3.update({
	id: "/login",
	path: "/login",
	getParentRoute: () => Route$4
});
var ForbiddenRoute = Route$2.update({
	id: "/forbidden",
	path: "/forbidden",
	getParentRoute: () => Route$4
});
var AuthedRoute = Route$6.update({
	id: "/_authed",
	getParentRoute: () => Route$4
});
var AuthedIndexRoute = Route$5.update({
	id: "/",
	path: "/",
	getParentRoute: () => AuthedRoute
});
var ApiHealthRoute = Route$1.update({
	id: "/api/health",
	path: "/api/health",
	getParentRoute: () => Route$4
});
var AuthedObservationsRoute = Route$10.update({
	id: "/observations",
	path: "/observations",
	getParentRoute: () => AuthedRoute
});
var AuthedDeliveriesRoute = Route$9.update({
	id: "/deliveries",
	path: "/deliveries",
	getParentRoute: () => AuthedRoute
});
var AuthedChannelsIndexRoute = Route$8.update({
	id: "/channels/",
	path: "/channels/",
	getParentRoute: () => AuthedRoute
});
var ApiAuthSplatRoute = Route.update({
	id: "/api/auth/$",
	path: "/api/auth/$",
	getParentRoute: () => Route$4
});
var AuthedRouteChildren = {
	AuthedDeliveriesRoute,
	AuthedObservationsRoute,
	AuthedIndexRoute,
	AuthedChannelsChannelIdRoute: Route$7.update({
		id: "/channels/$channelId",
		path: "/channels/$channelId",
		getParentRoute: () => AuthedRoute
	}),
	AuthedChannelsIndexRoute
};
var rootRouteChildren = {
	AuthedRoute: AuthedRoute._addFileChildren(AuthedRouteChildren),
	ForbiddenRoute,
	LoginRoute,
	ApiHealthRoute,
	ApiAuthSplatRoute
};
var routeTree = Route$4._addFileChildren(rootRouteChildren)._addFileTypes();
function getRouter() {
	return createRouter({
		defaultPreload: "intent",
		routeTree,
		scrollRestoration: true
	});
}
//#endregion
export { getRouter };
