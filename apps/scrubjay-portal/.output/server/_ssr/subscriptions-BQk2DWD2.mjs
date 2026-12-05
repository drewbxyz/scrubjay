import { n as createServerFn } from "./ssr.mjs";
import { t as createSsrRpc } from "./createSsrRpc-C0Mfoaa2.mjs";
import { h as object, l as boolean, v as string } from "../_libs/zod.mjs";
import { f as listSubscriptionsQuerySchema, r as channelIdSchema } from "./bot-api-BQh7bCqF.mjs";
//#region node_modules/.nitro/vite/services/ssr/assets/subscriptions-BQk2DWD2.js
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
var listSubscriptions = createServerFn({ method: "GET" }).validator(listSubscriptionsQuerySchema).handler(createSsrRpc("4311f9569164a50b8058be03df52f28352e82cdf6e487a6261583e9b95969d5a"));
var createSubscription = createServerFn({ method: "POST" }).validator(createInputSchema).handler(createSsrRpc("198c88ab5f31734ea00463a671dd59d48fd4b91382956fe49ffc42df16976650"));
var updateSubscription = createServerFn({ method: "POST" }).validator(updateInputSchema).handler(createSsrRpc("7cf69deedadce2fe7254abd1b11f3145ef9f99953463300ced45bf3480b59943"));
var deleteSubscription = createServerFn({ method: "POST" }).validator(regionKeyInputSchema).handler(createSsrRpc("6d125d372f6a801bfb0afbbc8187c0c0d6a759c2b43e8eb64832bde4babed65b"));
//#endregion
export { updateSubscription as a, listSubscriptions as i, deleteSubscription as n, deletedResponseSchema as r, createSubscription as t };
