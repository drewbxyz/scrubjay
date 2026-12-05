import { S as prettifyError, b as url, c as array, h as object, v as string } from "../_libs/zod.mjs";
//#region node_modules/.nitro/vite/services/ssr/assets/env-Bdv3QFaW.js
var snowflake = string().regex(/^\d{17,20}$/);
var envSchema = object({
	BETTER_AUTH_SECRET: string().min(32),
	BETTER_AUTH_URL: url(),
	BOT_API_URL: url(),
	DATABASE_URL: url(),
	DISCORD_CLIENT_ID: string().min(1),
	DISCORD_CLIENT_SECRET: string().min(1),
	PORTAL_OPERATOR_IDS: string().transform((raw) => raw.split(",").map((id) => id.trim()).filter((id) => id.length > 0)).pipe(array(snowflake).min(1)),
	SCRUBJAY_API_TOKEN: string().min(32)
});
function parseEnv(source) {
	const result = envSchema.safeParse(source);
	if (!result.success) throw new Error(`Invalid environment:\n${prettifyError(result.error)}`);
	return result.data;
}
var cached;
function env() {
	cached ??= parseEnv(process.env);
	return cached;
}
//#endregion
export { env as t };
