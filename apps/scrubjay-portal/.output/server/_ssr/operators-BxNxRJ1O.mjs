import { t as getRequest } from "./server-CFhrnsOm.mjs";
import { t as TSS_SERVER_FUNCTION } from "./ssr.mjs";
import { t as env } from "./env-Bdv3QFaW.mjs";
import { l as eq } from "../_libs/drizzle-orm.mjs";
import { n as getDb, r as portal_account, t as getAuth } from "./auth-Bpg-n7pj.mjs";
//#region node_modules/.nitro/vite/services/ssr/assets/operators-BxNxRJ1O.js
var createServerRpc = (serverFnMeta, splitImportFn) => {
	const url = "/_serverFn/" + serverFnMeta.id;
	return Object.assign(splitImportFn, {
		url,
		serverFnMeta,
		[TSS_SERVER_FUNCTION]: true
	});
};
var UnauthenticatedError = class extends Error {
	constructor() {
		super("not signed in");
		this.name = "UnauthenticatedError";
	}
};
var ForbiddenError = class extends Error {
	constructor() {
		super("not an operator");
		this.name = "ForbiddenError";
	}
};
function pickDiscordAccountId(accounts) {
	return accounts.find((account) => account.providerId === "discord")?.accountId;
}
function resolveSessionStatus(discordId, allowlist) {
	return discordId !== void 0 && allowlist.includes(discordId) ? "operator" : "forbidden";
}
async function discordIdForUser(userId) {
	return pickDiscordAccountId(await getDb().select({
		accountId: portal_account.accountId,
		providerId: portal_account.providerId
	}).from(portal_account).where(eq(portal_account.userId, userId)));
}
/** Session + allowlist gate; every data server function calls this first. */
async function requireOperator() {
	const session = await getAuth().api.getSession({ headers: getRequest().headers });
	if (!session) throw new UnauthenticatedError();
	const discordId = await discordIdForUser(session.user.id);
	if (resolveSessionStatus(discordId, env().PORTAL_OPERATOR_IDS) !== "operator") throw new ForbiddenError();
	return {
		discordId,
		name: session.user.name,
		userId: session.user.id
	};
}
//#endregion
export { resolveSessionStatus as i, pickDiscordAccountId as n, requireOperator as r, createServerRpc as t };
