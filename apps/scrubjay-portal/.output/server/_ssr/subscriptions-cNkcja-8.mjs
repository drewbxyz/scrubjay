import { n as createServerFn } from "./ssr.mjs";
import { h as object, l as boolean, v as string } from "../_libs/zod.mjs";
import { _ as toQuery, a as createSubscriptionResponseSchema, f as listSubscriptionsQuerySchema, n as botApi, p as listSubscriptionsResponseSchema, r as channelIdSchema, v as updateSubscriptionResponseSchema } from "./bot-api-BQh7bCqF.mjs";
import { r as requireOperator, t as createServerRpc } from "./operators-BxNxRJ1O.mjs";
//#region node_modules/.nitro/vite/services/ssr/assets/subscriptions-cNkcja-8.js
var deletedResponseSchema = object({ deleted: boolean() });
var createInputSchema = object({
	channelId: channelIdSchema,
	regionCode: string().min(1)
});
var regionKeyInputSchema = object({
	channelId: channelIdSchema,
	countyCode: string().min(1),
	stateCode: string().min(1)
});
var updateInputSchema = regionKeyInputSchema.extend({ active: boolean() });
function listSubscriptionsImpl(query) {
	return botApi(listSubscriptionsResponseSchema, {
		endpoint: "subscriptions.list",
		path: `/api/v1/subscriptions${toQuery(query)}`
	});
}
function createSubscriptionImpl(input) {
	return botApi(createSubscriptionResponseSchema, {
		body: { regionCode: input.regionCode },
		endpoint: "subscriptions.create",
		method: "POST",
		path: `/api/v1/channels/${input.channelId}/subscriptions`
	});
}
function updateSubscriptionImpl(input) {
	return botApi(updateSubscriptionResponseSchema, {
		body: {
			active: input.active,
			countyCode: input.countyCode,
			stateCode: input.stateCode
		},
		endpoint: "subscriptions.update",
		method: "PATCH",
		path: `/api/v1/channels/${input.channelId}/subscriptions`
	});
}
function deleteSubscriptionImpl(input) {
	return botApi(deletedResponseSchema, {
		endpoint: "subscriptions.delete",
		method: "DELETE",
		path: `/api/v1/channels/${input.channelId}/subscriptions${toQuery({
			countyCode: input.countyCode,
			stateCode: input.stateCode
		})}`
	});
}
var listSubscriptions_createServerFn_handler = createServerRpc({
	id: "4311f9569164a50b8058be03df52f28352e82cdf6e487a6261583e9b95969d5a",
	name: "listSubscriptions",
	filename: "src/server/functions/subscriptions.ts"
}, (opts) => listSubscriptions.__executeServer(opts));
var listSubscriptions = createServerFn({ method: "GET" }).validator(listSubscriptionsQuerySchema).handler(listSubscriptions_createServerFn_handler, async ({ data }) => {
	await requireOperator();
	return listSubscriptionsImpl(data);
});
var createSubscription_createServerFn_handler = createServerRpc({
	id: "198c88ab5f31734ea00463a671dd59d48fd4b91382956fe49ffc42df16976650",
	name: "createSubscription",
	filename: "src/server/functions/subscriptions.ts"
}, (opts) => createSubscription.__executeServer(opts));
var createSubscription = createServerFn({ method: "POST" }).validator(createInputSchema).handler(createSubscription_createServerFn_handler, async ({ data }) => {
	await requireOperator();
	return createSubscriptionImpl(data);
});
var updateSubscription_createServerFn_handler = createServerRpc({
	id: "7cf69deedadce2fe7254abd1b11f3145ef9f99953463300ced45bf3480b59943",
	name: "updateSubscription",
	filename: "src/server/functions/subscriptions.ts"
}, (opts) => updateSubscription.__executeServer(opts));
var updateSubscription = createServerFn({ method: "POST" }).validator(updateInputSchema).handler(updateSubscription_createServerFn_handler, async ({ data }) => {
	await requireOperator();
	return updateSubscriptionImpl(data);
});
var deleteSubscription_createServerFn_handler = createServerRpc({
	id: "6d125d372f6a801bfb0afbbc8187c0c0d6a759c2b43e8eb64832bde4babed65b",
	name: "deleteSubscription",
	filename: "src/server/functions/subscriptions.ts"
}, (opts) => deleteSubscription.__executeServer(opts));
var deleteSubscription = createServerFn({ method: "POST" }).validator(regionKeyInputSchema).handler(deleteSubscription_createServerFn_handler, async ({ data }) => {
	await requireOperator();
	return deleteSubscriptionImpl(data);
});
//#endregion
export { createSubscription_createServerFn_handler, deleteSubscription_createServerFn_handler, listSubscriptions_createServerFn_handler, updateSubscription_createServerFn_handler };
