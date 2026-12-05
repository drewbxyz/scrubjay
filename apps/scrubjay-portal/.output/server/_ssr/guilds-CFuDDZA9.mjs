import { n as createServerFn } from "./ssr.mjs";
import { n as botApi, o as guildsResponseSchema } from "./bot-api-BQh7bCqF.mjs";
import { r as requireOperator, t as createServerRpc } from "./operators-BxNxRJ1O.mjs";
//#region node_modules/.nitro/vite/services/ssr/assets/guilds-CFuDDZA9.js
function fetchGuildsImpl() {
	return botApi(guildsResponseSchema, {
		endpoint: "guilds.list",
		path: "/api/v1/guilds"
	});
}
var fetchGuilds_createServerFn_handler = createServerRpc({
	id: "ac8afe5b8ebf3a1ed601b14432d332b57c46d69dbf66e7f97e488598eac735ec",
	name: "fetchGuilds",
	filename: "src/server/functions/guilds.ts"
}, (opts) => fetchGuilds.__executeServer(opts));
var fetchGuilds = createServerFn({ method: "GET" }).handler(fetchGuilds_createServerFn_handler, async () => {
	await requireOperator();
	return fetchGuildsImpl();
});
//#endregion
export { fetchGuilds_createServerFn_handler };
