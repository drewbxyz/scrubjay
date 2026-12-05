import { M as require_jsx_runtime } from "./_libs/@base-ui/react+[...].mjs";
import { d as Link } from "./_libs/@tanstack/react-router+[...].mjs";
import { t as Route } from "./_authed-XgocZPgM.mjs";
import { t as Badge } from "./_ssr/badge-DVIKFGgX.mjs";
import { i as CardTitle, n as CardContent, r as CardHeader, t as Card } from "./_ssr/card-3JVjv7XF.mjs";
import { a as TableHeader, i as TableHead, n as TableBody, o as TableRow, r as TableCell, t as Table } from "./_ssr/table-D7HlH-tD.mjs";
//#region node_modules/.nitro/vite/services/ssr/assets/_authed-BI1NhiT9.js
var import_jsx_runtime = require_jsx_runtime();
function Dashboard() {
	const { failures, health, pending, regions } = Route.useLoaderData();
	return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
		className: "flex flex-col gap-6",
		children: [
			/* @__PURE__ */ (0, import_jsx_runtime.jsx)("h1", {
				className: "text-xl font-semibold",
				children: "Dashboard"
			}),
			/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
				className: "grid grid-cols-1 gap-4 md:grid-cols-3",
				children: [
					/* @__PURE__ */ (0, import_jsx_runtime.jsxs)(Card, { children: [/* @__PURE__ */ (0, import_jsx_runtime.jsx)(CardHeader, { children: /* @__PURE__ */ (0, import_jsx_runtime.jsx)(CardTitle, { children: "Bot health" }) }), /* @__PURE__ */ (0, import_jsx_runtime.jsx)(CardContent, { children: /* @__PURE__ */ (0, import_jsx_runtime.jsx)(Badge, {
						variant: health.ok ? "default" : "destructive",
						children: health.status
					}) })] }),
					/* @__PURE__ */ (0, import_jsx_runtime.jsxs)(Card, { children: [/* @__PURE__ */ (0, import_jsx_runtime.jsx)(CardHeader, { children: /* @__PURE__ */ (0, import_jsx_runtime.jsx)(CardTitle, { children: "Pending alerts" }) }), /* @__PURE__ */ (0, import_jsx_runtime.jsx)(CardContent, {
						className: "text-3xl font-semibold",
						children: pending.alerts.length
					})] }),
					/* @__PURE__ */ (0, import_jsx_runtime.jsxs)(Card, { children: [/* @__PURE__ */ (0, import_jsx_runtime.jsx)(CardHeader, { children: /* @__PURE__ */ (0, import_jsx_runtime.jsx)(CardTitle, { children: "Ingest regions" }) }), /* @__PURE__ */ (0, import_jsx_runtime.jsxs)(CardContent, {
						className: "flex flex-wrap gap-2",
						children: [regions.regions.map((region) => /* @__PURE__ */ (0, import_jsx_runtime.jsxs)(Badge, {
							variant: "outline",
							children: [
								region.stateCode,
								" · ",
								region.subscriptions.length
							]
						}, region.stateCode)), regions.regions.length === 0 ? /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", {
							className: "text-sm text-neutral-400",
							children: "No subscriptions yet"
						}) : null]
					})] })
				]
			}),
			/* @__PURE__ */ (0, import_jsx_runtime.jsxs)(Card, { children: [/* @__PURE__ */ (0, import_jsx_runtime.jsx)(CardHeader, { children: /* @__PURE__ */ (0, import_jsx_runtime.jsx)(CardTitle, { children: "Recent delivery failures" }) }), /* @__PURE__ */ (0, import_jsx_runtime.jsxs)(CardContent, { children: [failures.deliveries.length === 0 ? /* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", {
				className: "text-sm text-neutral-400",
				children: "No recent failures."
			}) : /* @__PURE__ */ (0, import_jsx_runtime.jsxs)(Table, { children: [/* @__PURE__ */ (0, import_jsx_runtime.jsx)(TableHeader, { children: /* @__PURE__ */ (0, import_jsx_runtime.jsxs)(TableRow, { children: [
				/* @__PURE__ */ (0, import_jsx_runtime.jsx)(TableHead, { children: "Alert" }),
				/* @__PURE__ */ (0, import_jsx_runtime.jsx)(TableHead, { children: "Channel" }),
				/* @__PURE__ */ (0, import_jsx_runtime.jsx)(TableHead, { children: "Kind" }),
				/* @__PURE__ */ (0, import_jsx_runtime.jsx)(TableHead, { children: "Detail" }),
				/* @__PURE__ */ (0, import_jsx_runtime.jsx)(TableHead, { children: "Sent at" })
			] }) }), /* @__PURE__ */ (0, import_jsx_runtime.jsx)(TableBody, { children: failures.deliveries.map((delivery) => /* @__PURE__ */ (0, import_jsx_runtime.jsxs)(TableRow, { children: [
				/* @__PURE__ */ (0, import_jsx_runtime.jsx)(TableCell, {
					className: "font-mono text-xs",
					children: delivery.alertId
				}),
				/* @__PURE__ */ (0, import_jsx_runtime.jsx)(TableCell, {
					className: "font-mono text-xs",
					children: delivery.channelId
				}),
				/* @__PURE__ */ (0, import_jsx_runtime.jsx)(TableCell, { children: delivery.kind }),
				/* @__PURE__ */ (0, import_jsx_runtime.jsx)(TableCell, { children: delivery.detail ?? "—" }),
				/* @__PURE__ */ (0, import_jsx_runtime.jsx)(TableCell, { children: delivery.sentAt ?? "—" })
			] }, delivery.id)) })] }), /* @__PURE__ */ (0, import_jsx_runtime.jsx)(Link, {
				className: "mt-2 inline-block text-sm text-indigo-400",
				to: "/deliveries",
				children: "All deliveries →"
			})] })] })
		]
	});
}
//#endregion
export { Dashboard as component };
