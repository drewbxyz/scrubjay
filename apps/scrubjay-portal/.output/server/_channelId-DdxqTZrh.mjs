import { c as lazyRouteComponent, l as createFileRoute } from "./_libs/@tanstack/react-router+[...].mjs";
import { n as createServerFn } from "./_ssr/ssr.mjs";
import { t as createSsrRpc } from "./_ssr/createSsrRpc-C0Mfoaa2.mjs";
import { h as object, v as string } from "./_libs/zod.mjs";
import { r as channelIdSchema } from "./_ssr/bot-api-BQh7bCqF.mjs";
import { i as listSubscriptions } from "./_ssr/subscriptions-BQk2DWD2.mjs";
import { t as fetchGuilds } from "./_ssr/guilds-BqJ6I951.mjs";
//#region node_modules/.nitro/vite/services/ssr/assets/_channelId-DdxqTZrh.js
var channelInputSchema = object({ channelId: channelIdSchema });
var filterInputSchema = channelInputSchema.extend({ commonName: string().min(1) });
var listFilters = createServerFn({ method: "GET" }).validator(channelInputSchema).handler(createSsrRpc("68466015b92b450ccb977b2764858db3a16bd4b2805bbd7f5fcf8739f66644da"));
var addFilter = createServerFn({ method: "POST" }).validator(filterInputSchema).handler(createSsrRpc("d8a141b9e4682fc34e597d6ac2fb812a400864233989ae7b6479a8661f28f556"));
var removeFilter = createServerFn({ method: "POST" }).validator(filterInputSchema).handler(createSsrRpc("bde77a606703433643e57327a6880d34f2661eab33f0181ccaa09f86ad42567f"));
var $$splitComponentImporter = () => import("./_channelId-dG_a4KMQ.mjs");
var Route = createFileRoute("/_authed/channels/$channelId")({
	component: lazyRouteComponent($$splitComponentImporter, "component"),
	loader: async ({ params }) => {
		const [guilds, subscriptions, filters] = await Promise.all([
			fetchGuilds(),
			listSubscriptions({ data: { channelId: params.channelId } }),
			listFilters({ data: { channelId: params.channelId } })
		]);
		return {
			channel: guilds.guilds.flatMap((guild) => guild.channels.map((c) => ({
				...c,
				guildName: guild.name
			}))).find((c) => c.id === params.channelId),
			filters,
			subscriptions
		};
	}
});
//#endregion
export { addFilter as n, removeFilter as r, Route as t };
