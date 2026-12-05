import { M as require_jsx_runtime } from "../_libs/@base-ui/react+[...].mjs";
import { a as TableHeader, i as TableHead, n as TableBody, o as TableRow, r as TableCell, t as Table } from "./table-D7HlH-tD.mjs";
import { n as Input$1, t as Button$1 } from "./input-CKH5UukU.mjs";
import { t as Route } from "./observations-CboDEojY.mjs";
//#region node_modules/.nitro/vite/services/ssr/assets/observations-B_gqct3K.js
var import_jsx_runtime = require_jsx_runtime();
function ObservationsPage() {
	const data = Route.useLoaderData();
	const navigate = Route.useNavigate();
	const search = Route.useSearch();
	return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
		className: "flex flex-col gap-4",
		children: [
			/* @__PURE__ */ (0, import_jsx_runtime.jsx)("h1", {
				className: "text-xl font-semibold",
				children: "Observations"
			}),
			/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("form", {
				className: "flex flex-wrap gap-2",
				onSubmit: (event) => {
					event.preventDefault();
					const form = new FormData(event.currentTarget);
					navigate({ search: {
						countyCode: String(form.get("countyCode") ?? "") || void 0,
						offset: 0,
						speciesCode: String(form.get("speciesCode") ?? "") || void 0,
						stateCode: String(form.get("stateCode") ?? "") || void 0
					} });
				},
				children: [
					/* @__PURE__ */ (0, import_jsx_runtime.jsx)(Input$1, {
						className: "w-28 font-mono",
						defaultValue: search.stateCode ?? "",
						name: "stateCode",
						placeholder: "US-CA"
					}),
					/* @__PURE__ */ (0, import_jsx_runtime.jsx)(Input$1, {
						className: "w-36 font-mono",
						defaultValue: search.countyCode ?? "",
						name: "countyCode",
						placeholder: "US-CA-085"
					}),
					/* @__PURE__ */ (0, import_jsx_runtime.jsx)(Input$1, {
						className: "w-36 font-mono",
						defaultValue: search.speciesCode ?? "",
						name: "speciesCode",
						placeholder: "species code"
					}),
					/* @__PURE__ */ (0, import_jsx_runtime.jsx)(Button$1, {
						type: "submit",
						variant: "outline",
						children: "Filter"
					})
				]
			}),
			/* @__PURE__ */ (0, import_jsx_runtime.jsxs)(Table, { children: [/* @__PURE__ */ (0, import_jsx_runtime.jsx)(TableHeader, { children: /* @__PURE__ */ (0, import_jsx_runtime.jsxs)(TableRow, { children: [
				/* @__PURE__ */ (0, import_jsx_runtime.jsx)(TableHead, { children: "Species" }),
				/* @__PURE__ */ (0, import_jsx_runtime.jsx)(TableHead, { children: "Where" }),
				/* @__PURE__ */ (0, import_jsx_runtime.jsx)(TableHead, { children: "Observed" }),
				/* @__PURE__ */ (0, import_jsx_runtime.jsx)(TableHead, { children: "Ingested" }),
				/* @__PURE__ */ (0, import_jsx_runtime.jsx)(TableHead, { children: "Media" }),
				/* @__PURE__ */ (0, import_jsx_runtime.jsx)(TableHead, { children: "Checklist" })
			] }) }), /* @__PURE__ */ (0, import_jsx_runtime.jsx)(TableBody, { children: data.observations.map((obs) => /* @__PURE__ */ (0, import_jsx_runtime.jsxs)(TableRow, { children: [
				/* @__PURE__ */ (0, import_jsx_runtime.jsxs)(TableCell, { children: [
					obs.comName,
					" ",
					/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("span", {
						className: "text-neutral-500",
						children: [
							"(",
							obs.speciesCode,
							")"
						]
					})
				] }),
				/* @__PURE__ */ (0, import_jsx_runtime.jsxs)(TableCell, { children: [
					obs.locationName,
					" · ",
					obs.county,
					", ",
					obs.state
				] }),
				/* @__PURE__ */ (0, import_jsx_runtime.jsx)(TableCell, { children: obs.obsDt }),
				/* @__PURE__ */ (0, import_jsx_runtime.jsx)(TableCell, { children: obs.createdAt }),
				/* @__PURE__ */ (0, import_jsx_runtime.jsxs)(TableCell, { children: [
					"📷",
					obs.photoCount,
					" 🔊",
					obs.audioCount,
					" 🎬",
					obs.videoCount
				] }),
				/* @__PURE__ */ (0, import_jsx_runtime.jsx)(TableCell, {
					className: "font-mono text-xs",
					children: obs.subId
				})
			] }, `${obs.subId}/${obs.speciesCode}`)) })] }),
			/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
				className: "flex gap-2",
				children: [/* @__PURE__ */ (0, import_jsx_runtime.jsx)(Button$1, {
					disabled: search.offset === 0,
					onClick: () => void navigate({ search: (prev) => ({
						...prev,
						offset: Math.max(0, search.offset - 50)
					}) }),
					variant: "outline",
					children: "Previous"
				}), /* @__PURE__ */ (0, import_jsx_runtime.jsx)(Button$1, {
					disabled: !data.hasMore,
					onClick: () => void navigate({ search: (prev) => ({
						...prev,
						offset: search.offset + 50
					}) }),
					variant: "outline",
					children: "Next"
				})]
			})
		]
	});
}
//#endregion
export { ObservationsPage as component };
