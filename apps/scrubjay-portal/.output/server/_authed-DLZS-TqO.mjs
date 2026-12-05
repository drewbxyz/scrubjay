import { M as require_jsx_runtime } from "./_libs/@base-ui/react+[...].mjs";
import { d as Link, f as useNavigate, p as useRouter, s as Outlet } from "./_libs/@tanstack/react-router+[...].mjs";
import { t as Route } from "./_authed-S4Ah0qwP.mjs";
import { t as authClient } from "./_ssr/auth-client-Cea1d1Ki.mjs";
//#region node_modules/.nitro/vite/services/ssr/assets/_authed-DLZS-TqO.js
var import_jsx_runtime = require_jsx_runtime();
var NAV = [
	{
		label: "Dashboard",
		to: "/"
	},
	{
		label: "Channels",
		to: "/channels"
	},
	{
		label: "Observations",
		to: "/observations"
	},
	{
		label: "Deliveries",
		to: "/deliveries"
	}
];
function AuthedLayout() {
	const { user } = Route.useRouteContext();
	const navigate = useNavigate();
	const router = useRouter();
	return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
		className: "flex min-h-screen",
		children: [/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("aside", {
			className: "flex w-56 flex-col border-r border-neutral-800 p-4",
			children: [
				/* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", {
					className: "mb-6 text-lg font-semibold",
					children: "ScrubJay"
				}),
				/* @__PURE__ */ (0, import_jsx_runtime.jsx)("nav", {
					className: "flex flex-col gap-1",
					children: NAV.map((item) => /* @__PURE__ */ (0, import_jsx_runtime.jsx)(Link, {
						activeOptions: { exact: item.to === "/" },
						activeProps: { className: "bg-neutral-800 text-white" },
						className: "rounded px-3 py-2 text-neutral-300 hover:bg-neutral-900",
						to: item.to,
						children: item.label
					}, item.to))
				}),
				/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
					className: "mt-auto flex flex-col gap-2 text-sm text-neutral-400",
					children: [/* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { children: user.name }), /* @__PURE__ */ (0, import_jsx_runtime.jsx)("button", {
						className: "rounded border border-neutral-700 px-2 py-1 text-left hover:bg-neutral-800",
						onClick: () => void authClient.signOut().then(() => router.invalidate()).then(() => navigate({ to: "/login" })),
						type: "button",
						children: "Sign out"
					})]
				})
			]
		}), /* @__PURE__ */ (0, import_jsx_runtime.jsx)("main", {
			className: "flex-1 overflow-x-auto p-6",
			children: /* @__PURE__ */ (0, import_jsx_runtime.jsx)(Outlet, {})
		})]
	});
}
//#endregion
export { AuthedLayout as component };
