import { M as require_jsx_runtime } from "../_libs/@base-ui/react+[...].mjs";
import { t as authClient } from "./auth-client-Cea1d1Ki.mjs";
//#region node_modules/.nitro/vite/services/ssr/assets/login-BYmMI6uX.js
var import_jsx_runtime = require_jsx_runtime();
function LoginPage() {
	return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("main", {
		className: "flex min-h-screen flex-col items-center justify-center gap-6",
		children: [
			/* @__PURE__ */ (0, import_jsx_runtime.jsx)("h1", {
				className: "text-2xl font-semibold",
				children: "ScrubJay Portal"
			}),
			/* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", {
				className: "text-neutral-400",
				children: "Operator sign-in required."
			}),
			/* @__PURE__ */ (0, import_jsx_runtime.jsx)("button", {
				className: "rounded-md bg-indigo-600 px-4 py-2 font-medium hover:bg-indigo-500",
				onClick: () => authClient.signIn.social({
					callbackURL: "/",
					provider: "discord"
				}),
				type: "button",
				children: "Sign in with Discord"
			})
		]
	});
}
//#endregion
export { LoginPage as component };
