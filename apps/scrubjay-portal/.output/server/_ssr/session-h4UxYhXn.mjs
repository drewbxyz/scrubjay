import { t as getRequest } from "./server-CFhrnsOm.mjs";
import { n as createServerFn } from "./ssr.mjs";
import { t as env } from "./env-Bdv3QFaW.mjs";
import { l as eq } from "../_libs/drizzle-orm.mjs";
import { n as getDb, r as portal_account, t as getAuth } from "./auth-Bpg-n7pj.mjs";
import { i as resolveSessionStatus, n as pickDiscordAccountId, t as createServerRpc } from "./operators-BxNxRJ1O.mjs";
//#region node_modules/.nitro/vite/services/ssr/assets/session-h4UxYhXn.js
var getSessionUser_createServerFn_handler = createServerRpc({
	id: "7fc98e5772606e6079ab3b0d3bd94157476099de6eac2ae5d5d7ad55283701d4",
	name: "getSessionUser",
	filename: "src/server/functions/session.ts"
}, (opts) => getSessionUser.__executeServer(opts));
var getSessionUser = createServerFn({ method: "GET" }).handler(getSessionUser_createServerFn_handler, async () => {
	const session = await getAuth().api.getSession({ headers: getRequest().headers });
	if (!session) return { status: "anonymous" };
	const discordId = pickDiscordAccountId(await getDb().select({
		accountId: portal_account.accountId,
		providerId: portal_account.providerId
	}).from(portal_account).where(eq(portal_account.userId, session.user.id)));
	if (resolveSessionStatus(discordId, env().PORTAL_OPERATOR_IDS) !== "operator") return {
		name: session.user.name,
		status: "forbidden"
	};
	return {
		discordId,
		name: session.user.name,
		status: "operator"
	};
});
//#endregion
export { getSessionUser_createServerFn_handler };
