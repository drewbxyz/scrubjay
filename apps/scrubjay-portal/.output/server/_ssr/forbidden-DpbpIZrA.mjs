import { M as require_jsx_runtime } from "../_libs/@base-ui/react+[...].mjs";
import { f as useNavigate } from "../_libs/@tanstack/react-router+[...].mjs";
import { t as authClient } from "./auth-client-Cea1d1Ki.mjs";
//#region node_modules/.nitro/vite/services/ssr/assets/forbidden-DpbpIZrA.js
var import_jsx_runtime = require_jsx_runtime();
function ForbiddenPage() {
	const navigate = useNavigate();
	return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("main", {
		className: "flex min-h-screen flex-col items-center justify-center gap-4",
		children: [
			/* @__PURE__ */ (0, import_jsx_runtime.jsx)("h1", {
				className: "text-2xl font-semibold",
				children: "403 — not an operator"
			}),
			/* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", {
				className: "max-w-md text-center text-neutral-400",
				children: "You signed in successfully, but this Discord account is not on the operator allowlist for this ScrubJay deployment."
			}),
			/* @__PURE__ */ (0, import_jsx_runtime.jsx)("button", {
				className: "rounded-md border border-neutral-700 px-4 py-2 hover:bg-neutral-800",
				onClick: () => void authClient.signOut().then(() => navigate({ to: "/login" })),
				type: "button",
				children: "Sign out"
			})
		]
	});
}
//#endregion
export { ForbiddenPage as component };
