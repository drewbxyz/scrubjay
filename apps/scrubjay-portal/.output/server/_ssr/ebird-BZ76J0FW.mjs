import { n as createServerFn } from "./ssr.mjs";
import { h as object } from "../_libs/zod.mjs";
import { g as stateCodeSchema, i as countiesResponseSchema, n as botApi } from "./bot-api-BQh7bCqF.mjs";
import { r as requireOperator, t as createServerRpc } from "./operators-BxNxRJ1O.mjs";
//#region node_modules/.nitro/vite/services/ssr/assets/ebird-BZ76J0FW.js
var countiesInputSchema = object({ stateCode: stateCodeSchema });
function fetchCountiesImpl(stateCode) {
	return botApi(countiesResponseSchema, {
		endpoint: "ebird.counties",
		path: `/api/v1/ebird/regions/${stateCode}/counties`
	});
}
var fetchCounties_createServerFn_handler = createServerRpc({
	id: "1505398656a116348f5375036a0734399df646f90b4d37c6593a0c3edca4d97c",
	name: "fetchCounties",
	filename: "src/server/functions/ebird.ts"
}, (opts) => fetchCounties.__executeServer(opts));
var fetchCounties = createServerFn({ method: "GET" }).validator(countiesInputSchema).handler(fetchCounties_createServerFn_handler, async ({ data }) => {
	await requireOperator();
	return fetchCountiesImpl(data.stateCode);
});
//#endregion
export { fetchCounties_createServerFn_handler };
