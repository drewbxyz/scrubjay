import { c as lazyRouteComponent, l as createFileRoute } from "../_libs/@tanstack/react-router+[...].mjs";
import { h as object, n as number, v as string } from "../_libs/zod.mjs";
import { a as listObservations } from "./ops--3LhFwoV.mjs";
//#region node_modules/.nitro/vite/services/ssr/assets/observations-CboDEojY.js
var $$splitComponentImporter = () => import("./observations-B_gqct3K.mjs");
var searchSchema = object({
	countyCode: string().optional(),
	offset: number().int().min(0).default(0),
	speciesCode: string().optional(),
	stateCode: string().optional()
});
var Route = createFileRoute("/_authed/observations")({
	component: lazyRouteComponent($$splitComponentImporter, "component"),
	loader: ({ deps }) => listObservations({ data: {
		countyCode: deps.countyCode || void 0,
		limit: 50,
		offset: deps.offset,
		speciesCode: deps.speciesCode || void 0,
		stateCode: deps.stateCode || void 0
	} }),
	loaderDeps: ({ search }) => search,
	validateSearch: searchSchema
});
//#endregion
export { Route as t };
