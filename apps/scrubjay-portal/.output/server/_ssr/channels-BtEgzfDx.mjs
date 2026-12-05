import { M as require_jsx_runtime } from "../_libs/@base-ui/react+[...].mjs";
import { d as Link } from "../_libs/@tanstack/react-router+[...].mjs";
import { t as Badge } from "./badge-DVIKFGgX.mjs";
import { i as CardTitle, n as CardContent, r as CardHeader, t as Card } from "./card-3JVjv7XF.mjs";
import { t as Route } from "./channels-V9opSGeo.mjs";
//#region node_modules/.nitro/vite/services/ssr/assets/channels-BtEgzfDx.js
var import_jsx_runtime = require_jsx_runtime();
function ChannelsPage() {
	const { guilds, subscriptions } = Route.useLoaderData();
	const countByChannel = /* @__PURE__ */ new Map();
	for (const sub of subscriptions.subscriptions) countByChannel.set(sub.channelId, (countByChannel.get(sub.channelId) ?? 0) + 1);
	return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
		className: "flex flex-col gap-6",
		children: [/* @__PURE__ */ (0, import_jsx_runtime.jsx)("h1", {
			className: "text-xl font-semibold",
			children: "Channels"
		}), guilds.guilds.map((guild) => /* @__PURE__ */ (0, import_jsx_runtime.jsxs)(Card, { children: [/* @__PURE__ */ (0, import_jsx_runtime.jsx)(CardHeader, { children: /* @__PURE__ */ (0, import_jsx_runtime.jsx)(CardTitle, { children: guild.name }) }), /* @__PURE__ */ (0, import_jsx_runtime.jsx)(CardContent, {
			className: "flex flex-col gap-1",
			children: guild.channels.map((channel) => /* @__PURE__ */ (0, import_jsx_runtime.jsxs)(Link, {
				className: "flex items-center justify-between rounded px-3 py-2 hover:bg-neutral-900",
				params: { channelId: channel.id },
				to: "/channels/$channelId",
				children: [/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("span", { children: ["#", channel.name] }), /* @__PURE__ */ (0, import_jsx_runtime.jsxs)(Badge, {
					variant: "outline",
					children: [countByChannel.get(channel.id) ?? 0, " subscriptions"]
				})]
			}, channel.id))
		})] }, guild.id))]
	});
}
//#endregion
export { ChannelsPage as component };
