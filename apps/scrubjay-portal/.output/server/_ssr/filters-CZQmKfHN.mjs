import { n as createServerFn } from "./ssr.mjs";
import { h as object, v as string } from "../_libs/zod.mjs";
import { _ as toQuery, l as listFiltersResponseSchema, n as botApi, r as channelIdSchema, t as addFilterResponseSchema } from "./bot-api-BQh7bCqF.mjs";
import { r as deletedResponseSchema } from "./subscriptions-BQk2DWD2.mjs";
import { r as requireOperator, t as createServerRpc } from "./operators-BxNxRJ1O.mjs";
//#region node_modules/.nitro/vite/services/ssr/assets/filters-CZQmKfHN.js
var channelInputSchema = object({ channelId: channelIdSchema });
var filterInputSchema = channelInputSchema.extend({ commonName: string().min(1) });
function listFiltersImpl(channelId) {
	return botApi(listFiltersResponseSchema, {
		endpoint: "filters.list",
		path: `/api/v1/channels/${channelId}/filters`
	});
}
function addFilterImpl(input) {
	return botApi(addFilterResponseSchema, {
		body: { commonName: input.commonName },
		endpoint: "filters.add",
		method: "POST",
		path: `/api/v1/channels/${input.channelId}/filters`
	});
}
function removeFilterImpl(input) {
	return botApi(deletedResponseSchema, {
		endpoint: "filters.remove",
		method: "DELETE",
		path: `/api/v1/channels/${input.channelId}/filters${toQuery({ commonName: input.commonName })}`
	});
}
var listFilters_createServerFn_handler = createServerRpc({
	id: "68466015b92b450ccb977b2764858db3a16bd4b2805bbd7f5fcf8739f66644da",
	name: "listFilters",
	filename: "src/server/functions/filters.ts"
}, (opts) => listFilters.__executeServer(opts));
var listFilters = createServerFn({ method: "GET" }).validator(channelInputSchema).handler(listFilters_createServerFn_handler, async ({ data }) => {
	await requireOperator();
	return listFiltersImpl(data.channelId);
});
var addFilter_createServerFn_handler = createServerRpc({
	id: "d8a141b9e4682fc34e597d6ac2fb812a400864233989ae7b6479a8661f28f556",
	name: "addFilter",
	filename: "src/server/functions/filters.ts"
}, (opts) => addFilter.__executeServer(opts));
var addFilter = createServerFn({ method: "POST" }).validator(filterInputSchema).handler(addFilter_createServerFn_handler, async ({ data }) => {
	await requireOperator();
	return addFilterImpl(data);
});
var removeFilter_createServerFn_handler = createServerRpc({
	id: "bde77a606703433643e57327a6880d34f2661eab33f0181ccaa09f86ad42567f",
	name: "removeFilter",
	filename: "src/server/functions/filters.ts"
}, (opts) => removeFilter.__executeServer(opts));
var removeFilter = createServerFn({ method: "POST" }).validator(filterInputSchema).handler(removeFilter_createServerFn_handler, async ({ data }) => {
	await requireOperator();
	return removeFilterImpl(data);
});
//#endregion
export { addFilter_createServerFn_handler, listFilters_createServerFn_handler, removeFilter_createServerFn_handler };
