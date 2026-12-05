globalThis.__nitro_main__ = import.meta.url;
import { a as toEventHandler, c as serve, i as defineLazyEventHandler, n as HTTPError, r as defineHandler, s as NodeResponse, t as H3Core } from "./_libs/h3+rou3+srvx.mjs";
import { i as withoutTrailingSlash, n as joinURL, r as withLeadingSlash, t as decodePath } from "./_libs/ufo.mjs";
import { promises } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
//#region ../../node_modules/.pnpm/nitro@3.0.260610-beta_chokidar@5.0.0_dotenv@17.4.2_drizzle-orm@0.45.2_@opentelemetry+ap_ae808bb0174396ad87c8f0b4d1deeda3/node_modules/nitro/dist/runtime/internal/route-rules.mjs
var headers = ((m) => function headersRouteRule(event) {
	for (const [key, value] of Object.entries(m.options || {})) event.res.headers.set(key, value);
});
//#endregion
//#region #nitro/virtual/public-assets-data
var public_assets_data_default = {
	"/assets/_authed-Ck3hq6zR.js": {
		"type": "text/javascript; charset=utf-8",
		"etag": "\"58d-E7zKBEfBUe/Yk+SwsRcy1wMzoa8\"",
		"mtime": "2026-07-14T07:17:06.853Z",
		"size": 1421,
		"path": "../public/assets/_authed-Ck3hq6zR.js"
	},
	"/assets/_authed-D_012Jap.js": {
		"type": "text/javascript; charset=utf-8",
		"etag": "\"8ec-mTiK3nl8JnK0PPLbxFJT51rGkaE\"",
		"mtime": "2026-07-14T07:17:06.853Z",
		"size": 2284,
		"path": "../public/assets/_authed-D_012Jap.js"
	},
	"/assets/app-DicnWIvI.css": {
		"type": "text/css; charset=utf-8",
		"etag": "\"cbbb-eBh3jSlbXRi+s+imGu95Vids2HI\"",
		"mtime": "2026-07-14T07:17:06.854Z",
		"size": 52155,
		"path": "../public/assets/app-DicnWIvI.css"
	},
	"/assets/auth-client-BGE7sPHS.js": {
		"type": "text/javascript; charset=utf-8",
		"etag": "\"6e4c-0ECtzAaQ8D22E6x8hPyesgLAIVo\"",
		"mtime": "2026-07-14T07:17:06.853Z",
		"size": 28236,
		"path": "../public/assets/auth-client-BGE7sPHS.js"
	},
	"/assets/_channelId-5cRsy_Wr.js": {
		"type": "text/javascript; charset=utf-8",
		"etag": "\"4845-Uf76tHTWmuVvuPxx9bsPCJkPiY4\"",
		"mtime": "2026-07-14T07:17:06.853Z",
		"size": 18501,
		"path": "../public/assets/_channelId-5cRsy_Wr.js"
	},
	"/assets/card-DXneKddd.js": {
		"type": "text/javascript; charset=utf-8",
		"etag": "\"534-q0Ol0CMmF1UW6AiicZ/Sl1rrSVQ\"",
		"mtime": "2026-07-14T07:17:06.853Z",
		"size": 1332,
		"path": "../public/assets/card-DXneKddd.js"
	},
	"/assets/badge-Cp0rfghV.js": {
		"type": "text/javascript; charset=utf-8",
		"etag": "\"57d-mG87SEU1oPESVIZJJY7BxYtwCPU\"",
		"mtime": "2026-07-14T07:17:06.853Z",
		"size": 1405,
		"path": "../public/assets/badge-Cp0rfghV.js"
	},
	"/assets/channels-C4WtJRLB.js": {
		"type": "text/javascript; charset=utf-8",
		"etag": "\"3f7-uuzD1c+/R1kwZGzuQ+8RWWRjS5g\"",
		"mtime": "2026-07-14T07:17:06.853Z",
		"size": 1015,
		"path": "../public/assets/channels-C4WtJRLB.js"
	},
	"/assets/bot-api-Cv-liUsb.js": {
		"type": "text/javascript; charset=utf-8",
		"etag": "\"1287c-SYPtqmdRFtjs0kmj4BBqR6bunLg\"",
		"mtime": "2026-07-14T07:17:06.853Z",
		"size": 75900,
		"path": "../public/assets/bot-api-Cv-liUsb.js"
	},
	"/assets/forbidden-B72KmD_1.js": {
		"type": "text/javascript; charset=utf-8",
		"etag": "\"306-Yd/l0FPvdPfF3NYpSZUhfFqEWiU\"",
		"mtime": "2026-07-14T07:17:06.853Z",
		"size": 774,
		"path": "../public/assets/forbidden-B72KmD_1.js"
	},
	"/assets/geist-cyrillic-ext-wght-normal-DjL33-gN.woff2": {
		"type": "font/woff2",
		"etag": "\"1cfc-yYSDXNlt/tTRaj6rJo8ZMqvY7pQ\"",
		"mtime": "2026-07-14T07:17:06.854Z",
		"size": 7420,
		"path": "../public/assets/geist-cyrillic-ext-wght-normal-DjL33-gN.woff2"
	},
	"/assets/createServerFn-CG0U3yWz.js": {
		"type": "text/javascript; charset=utf-8",
		"etag": "\"10d5f-NCYlVcd3+rVuupTFk7pw9tZhJIc\"",
		"mtime": "2026-07-14T07:17:06.853Z",
		"size": 68959,
		"path": "../public/assets/createServerFn-CG0U3yWz.js"
	},
	"/assets/geist-cyrillic-wght-normal-BEAKL7Jp.woff2": {
		"type": "font/woff2",
		"etag": "\"3aec-5kpQSZEtAzzU5kdiuro3Zr2YR54\"",
		"mtime": "2026-07-14T07:17:06.854Z",
		"size": 15084,
		"path": "../public/assets/geist-cyrillic-wght-normal-BEAKL7Jp.woff2"
	},
	"/assets/geist-latin-ext-wght-normal-DC-KSUi6.woff2": {
		"type": "font/woff2",
		"etag": "\"4080-mZu3Z7sOWqglha+kefNbUA9Pp+Q\"",
		"mtime": "2026-07-14T07:17:06.855Z",
		"size": 16512,
		"path": "../public/assets/geist-latin-ext-wght-normal-DC-KSUi6.woff2"
	},
	"/assets/deliveries-BUUsYb9L.js": {
		"type": "text/javascript; charset=utf-8",
		"etag": "\"4567-CPydvEqrl3tDNzfsyUjTuU5r7Og\"",
		"mtime": "2026-07-14T07:17:06.853Z",
		"size": 17767,
		"path": "../public/assets/deliveries-BUUsYb9L.js"
	},
	"/assets/input-DkhuRQCS.js": {
		"type": "text/javascript; charset=utf-8",
		"etag": "\"3500-lRdlD2lXcpc/RwhG2WUKA5qyz3A\"",
		"mtime": "2026-07-14T07:17:06.853Z",
		"size": 13568,
		"path": "../public/assets/input-DkhuRQCS.js"
	},
	"/assets/login-idBSemEx.js": {
		"type": "text/javascript; charset=utf-8",
		"etag": "\"26d-z2ZvnAp8eNK2nozHiChdkslkaKk\"",
		"mtime": "2026-07-14T07:17:06.854Z",
		"size": 621,
		"path": "../public/assets/login-idBSemEx.js"
	},
	"/assets/geist-vietnamese-wght-normal-6IgcOCM7.woff2": {
		"type": "font/woff2",
		"etag": "\"1f44-6MZ7/PEEOeDVF0eHI650KpwKQV8\"",
		"mtime": "2026-07-14T07:17:06.855Z",
		"size": 8004,
		"path": "../public/assets/geist-vietnamese-wght-normal-6IgcOCM7.woff2"
	},
	"/assets/index-CmcaZxYN.js": {
		"type": "text/javascript; charset=utf-8",
		"etag": "\"456eb-Awgj+Kwtxa+bLj1dSvBXjP0ilz8\"",
		"mtime": "2026-07-14T07:17:06.852Z",
		"size": 284395,
		"path": "../public/assets/index-CmcaZxYN.js"
	},
	"/assets/jsx-runtime-bzQ4Vb5N.js": {
		"type": "text/javascript; charset=utf-8",
		"etag": "\"20d8-vMfP+4a4ykIjbw4InHkj3E5HWt0\"",
		"mtime": "2026-07-14T07:17:06.854Z",
		"size": 8408,
		"path": "../public/assets/jsx-runtime-bzQ4Vb5N.js"
	},
	"/assets/observations-C9z3oZHU.js": {
		"type": "text/javascript; charset=utf-8",
		"etag": "\"8ff-IqzewVNf1ISkp0VawD5ym8tPyOI\"",
		"mtime": "2026-07-14T07:17:06.854Z",
		"size": 2303,
		"path": "../public/assets/observations-C9z3oZHU.js"
	},
	"/assets/ops-CwLk_hT-.js": {
		"type": "text/javascript; charset=utf-8",
		"etag": "\"28d-uk+nN15hrKQy+qtDRdUF3eQAgSw\"",
		"mtime": "2026-07-14T07:17:06.854Z",
		"size": 653,
		"path": "../public/assets/ops-CwLk_hT-.js"
	},
	"/assets/subscriptions-C41M8i-F.js": {
		"type": "text/javascript; charset=utf-8",
		"etag": "\"295-xXCXzcyDuHiRkCeBpPUJQ2xpwBo\"",
		"mtime": "2026-07-14T07:17:06.854Z",
		"size": 661,
		"path": "../public/assets/subscriptions-C41M8i-F.js"
	},
	"/assets/geist-latin-wght-normal-BgDaEnEv.woff2": {
		"type": "font/woff2",
		"etag": "\"72d8-9J+D7/6th5UzRxIgoFX9awJv47A\"",
		"mtime": "2026-07-14T07:17:06.855Z",
		"size": 29400,
		"path": "../public/assets/geist-latin-wght-normal-BgDaEnEv.woff2"
	},
	"/assets/select-BloAthaf.js": {
		"type": "text/javascript; charset=utf-8",
		"etag": "\"1b335-UTGRxFBPXSMhO8wK9+6yJqeCbfY\"",
		"mtime": "2026-07-14T07:17:06.854Z",
		"size": 111413,
		"path": "../public/assets/select-BloAthaf.js"
	},
	"/assets/table-D0YnPM8A.js": {
		"type": "text/javascript; charset=utf-8",
		"etag": "\"4c3-mHiYYPfw+meS+rYlNIEsl/qzCIE\"",
		"mtime": "2026-07-14T07:17:06.854Z",
		"size": 1219,
		"path": "../public/assets/table-D0YnPM8A.js"
	},
	"/assets/useNavigate-Dp7Leol8.js": {
		"type": "text/javascript; charset=utf-8",
		"etag": "\"fe-ZTUEPWDfxsTBrXmr7Zqtg8+jHKU\"",
		"mtime": "2026-07-14T07:17:06.854Z",
		"size": 254,
		"path": "../public/assets/useNavigate-Dp7Leol8.js"
	},
	"/assets/utils-B1H57EvF.js": {
		"type": "text/javascript; charset=utf-8",
		"etag": "\"7de5-7j28lucnYf+TVhew2BuGWs3wqEo\"",
		"mtime": "2026-07-14T07:17:06.854Z",
		"size": 32229,
		"path": "../public/assets/utils-B1H57EvF.js"
	}
};
//#endregion
//#region #nitro/virtual/public-assets-node
function readAsset(id) {
	const serverDir = dirname(fileURLToPath(globalThis.__nitro_main__));
	return promises.readFile(resolve(serverDir, public_assets_data_default[id].path));
}
//#endregion
//#region #nitro/virtual/public-assets
var publicAssetBases = {};
function isPublicAssetURL(id = "") {
	if (public_assets_data_default[id]) return true;
	for (const base in publicAssetBases) if (id.startsWith(base)) return true;
	return false;
}
function getAsset(id) {
	return public_assets_data_default[id];
}
//#endregion
//#region ../../node_modules/.pnpm/nitro@3.0.260610-beta_chokidar@5.0.0_dotenv@17.4.2_drizzle-orm@0.45.2_@opentelemetry+ap_ae808bb0174396ad87c8f0b4d1deeda3/node_modules/nitro/dist/runtime/internal/static.mjs
var METHODS = /* @__PURE__ */ new Set(["HEAD", "GET"]);
var EncodingMap = {
	gzip: ".gz",
	br: ".br",
	zstd: ".zst"
};
var static_default = defineHandler((event) => {
	if (event.req.method && !METHODS.has(event.req.method)) return;
	let id = decodePath(withLeadingSlash(withoutTrailingSlash(event.url.pathname)));
	let asset;
	const encodings = [...(event.req.headers.get("accept-encoding") || "").split(",").map((e) => EncodingMap[e.trim()]).filter(Boolean).sort(), ""];
	for (const encoding of encodings) for (const _id of [id + encoding, joinURL(id, "index.html" + encoding)]) {
		const _asset = getAsset(_id);
		if (_asset) {
			asset = _asset;
			id = _id;
			break;
		}
	}
	if (!asset) {
		if (isPublicAssetURL(id)) {
			event.res.headers.delete("Cache-Control");
			throw new HTTPError({ status: 404 });
		}
		return;
	}
	if (encodings.length > 1) event.res.headers.append("Vary", "Accept-Encoding");
	if (event.req.headers.get("if-none-match") === asset.etag) {
		event.res.status = 304;
		event.res.statusText = "Not Modified";
		return "";
	}
	const ifModifiedSinceH = event.req.headers.get("if-modified-since");
	const mtimeDate = new Date(asset.mtime);
	if (ifModifiedSinceH && asset.mtime && new Date(ifModifiedSinceH) >= mtimeDate) {
		event.res.status = 304;
		event.res.statusText = "Not Modified";
		return "";
	}
	if (asset.type) event.res.headers.set("Content-Type", asset.type);
	if (asset.etag && !event.res.headers.has("ETag")) event.res.headers.set("ETag", asset.etag);
	if (asset.mtime && !event.res.headers.has("Last-Modified")) event.res.headers.set("Last-Modified", mtimeDate.toUTCString());
	if (asset.encoding && !event.res.headers.has("Content-Encoding")) event.res.headers.set("Content-Encoding", asset.encoding);
	if (asset.size > 0 && !event.res.headers.has("Content-Length")) event.res.headers.set("Content-Length", asset.size.toString());
	return readAsset(id);
});
//#endregion
//#region #nitro/virtual/routing
var findRouteRules = /* @__PURE__ */ (() => {
	const $0 = [{
		name: "headers",
		route: "/assets/**",
		handler: headers,
		options: { "cache-control": "public, max-age=31536000, immutable" }
	}];
	return (m, p) => {
		let r = [];
		if (p.charCodeAt(p.length - 1) === 47) p = p.slice(0, -1) || "/";
		let s = p.split("/");
		if (s.length > 1) {
			if (s[1] === "assets") r.unshift({
				data: $0,
				params: { "_": s.slice(2).join("/") }
			});
		}
		return r;
	};
})();
var _lazy_y4mDXY = defineLazyEventHandler(() => import("./_chunks/ssr-renderer.mjs"));
var findRoute = /* @__PURE__ */ (() => {
	const data = {
		route: "/**",
		handler: _lazy_y4mDXY
	};
	return ((_m, p) => {
		return {
			data,
			params: { "_": p.slice(1) }
		};
	});
})();
var globalMiddleware = [toEventHandler(static_default)].filter(Boolean);
//#endregion
//#region ../../node_modules/.pnpm/nitro@3.0.260610-beta_chokidar@5.0.0_dotenv@17.4.2_drizzle-orm@0.45.2_@opentelemetry+ap_ae808bb0174396ad87c8f0b4d1deeda3/node_modules/nitro/dist/runtime/internal/error/prod.mjs
var errorHandler = (error, event) => {
	const res = defaultHandler(error, event);
	return new NodeResponse(typeof res.body === "string" ? res.body : JSON.stringify(res.body, null, 2), res);
};
function defaultHandler(error, event) {
	const unhandled = error.unhandled ?? !HTTPError.isError(error);
	const { status = 500, statusText = "" } = unhandled ? {} : error;
	if (status === 404) {
		const url = event.url || new URL(event.req.url);
		const baseURL = "/";
		if (/^\/[^/]/.test(baseURL) && !url.pathname.startsWith(baseURL)) return {
			status: 302,
			headers: new Headers({ location: `${baseURL}${url.pathname.slice(1)}${url.search}` })
		};
	}
	const headers = new Headers(unhandled ? {} : error.headers);
	headers.set("content-type", "application/json; charset=utf-8");
	return {
		status,
		statusText,
		headers,
		body: {
			error: true,
			...unhandled ? {
				status,
				unhandled: true
			} : typeof error.toJSON === "function" ? error.toJSON() : {
				status,
				statusText,
				message: error.message
			}
		}
	};
}
//#endregion
//#region #nitro/virtual/error-handler
var errorHandlers = [errorHandler];
async function error_handler_default(error, event) {
	for (const handler of errorHandlers) try {
		const response = await handler(error, event, { defaultHandler });
		if (response) return response;
	} catch (error) {
		console.error(error);
	}
}
//#endregion
//#region #nitro/virtual/app
function createNitroApp() {
	const captureError = (error, errorCtx) => {
		if (errorCtx?.event) {
			const errors = errorCtx.event.req.context?.nitro?.errors;
			if (errors) errors.push({
				error,
				context: errorCtx
			});
		}
	};
	const h3App = createH3App({ onError(error, event) {
		return error_handler_default(error, event);
	} });
	let appHandler = (req) => {
		req.context ||= {};
		req.context.nitro = req.context.nitro || { errors: [] };
		return h3App.fetch(req);
	};
	return {
		fetch: appHandler,
		h3: h3App,
		hooks: void 0,
		captureError
	};
}
function createH3App(config) {
	const h3App = new H3Core(config);
	h3App["~findRoute"] = (event) => findRoute(event.req.method, event.url.pathname);
	h3App["~middleware"].push(...globalMiddleware);
	h3App["~getMiddleware"] = (event, route) => {
		const pathname = event.url.pathname;
		const method = event.req.method;
		const middleware = [];
		const routeRules = getRouteRules(method, pathname);
		event.context.routeRules = routeRules?.routeRules;
		if (routeRules?.routeRuleMiddleware.length) middleware.push(...routeRules.routeRuleMiddleware);
		middleware.push(...h3App["~middleware"]);
		if (route?.data?.middleware?.length) middleware.push(...route.data.middleware);
		return middleware;
	};
	return h3App;
}
//#endregion
//#region ../../node_modules/.pnpm/nitro@3.0.260610-beta_chokidar@5.0.0_dotenv@17.4.2_drizzle-orm@0.45.2_@opentelemetry+ap_ae808bb0174396ad87c8f0b4d1deeda3/node_modules/nitro/dist/runtime/internal/app.mjs
var APP_ID = "default";
function useNitroApp() {
	let instance = useNitroApp._instance;
	if (instance) return instance;
	instance = useNitroApp._instance = createNitroApp();
	globalThis.__nitro__ = globalThis.__nitro__ || {};
	globalThis.__nitro__[APP_ID] = instance;
	return instance;
}
function getRouteRules(method, pathname) {
	const m = findRouteRules(method, pathname);
	if (!m?.length) return { routeRuleMiddleware: [] };
	const routeRules = {};
	for (const layer of m) for (const rule of layer.data) {
		const currentRule = routeRules[rule.name];
		if (currentRule) {
			if (rule.options === false) {
				delete routeRules[rule.name];
				continue;
			}
			if (typeof currentRule.options === "object" && typeof rule.options === "object") currentRule.options = {
				...currentRule.options,
				...rule.options
			};
			else currentRule.options = rule.options;
			currentRule.route = rule.route;
			currentRule.params = {
				...currentRule.params,
				...layer.params
			};
		} else if (rule.options !== false) routeRules[rule.name] = {
			...rule,
			params: layer.params
		};
	}
	const middleware = [];
	const orderedRules = Object.values(routeRules).sort((a, b) => (a.handler?.order || 0) - (b.handler?.order || 0));
	for (const rule of orderedRules) {
		if (rule.options === false || !rule.handler) continue;
		middleware.push(rule.handler(rule));
	}
	return {
		routeRules,
		routeRuleMiddleware: middleware
	};
}
//#endregion
//#region ../../node_modules/.pnpm/nitro@3.0.260610-beta_chokidar@5.0.0_dotenv@17.4.2_drizzle-orm@0.45.2_@opentelemetry+ap_ae808bb0174396ad87c8f0b4d1deeda3/node_modules/nitro/dist/runtime/internal/error/hooks.mjs
function _captureError(error, type) {
	console.error(`[${type}]`, error);
	useNitroApp().captureError?.(error, { tags: [type] });
}
function trapUnhandledErrors() {
	process.on("unhandledRejection", (error) => _captureError(error, "unhandledRejection"));
	process.on("uncaughtException", (error) => _captureError(error, "uncaughtException"));
}
//#endregion
//#region #nitro/virtual/tracing
var tracingSrvxPlugins = [];
//#endregion
//#region ../../node_modules/.pnpm/nitro@3.0.260610-beta_chokidar@5.0.0_dotenv@17.4.2_drizzle-orm@0.45.2_@opentelemetry+ap_ae808bb0174396ad87c8f0b4d1deeda3/node_modules/nitro/dist/presets/node/runtime/node-server.mjs
var _parsedPort = Number.parseInt(process.env.NITRO_PORT ?? process.env.PORT ?? "");
var port = Number.isNaN(_parsedPort) ? 3e3 : _parsedPort;
var host = process.env.NITRO_HOST || process.env.HOST;
var cert = process.env.NITRO_SSL_CERT;
var key = process.env.NITRO_SSL_KEY;
var nitroApp = useNitroApp();
serve({
	port,
	hostname: host,
	tls: cert && key ? {
		cert,
		key
	} : void 0,
	fetch: nitroApp.fetch,
	plugins: [...tracingSrvxPlugins]
});
trapUnhandledErrors();
var node_server_default = {};
//#endregion
export { node_server_default as default };
