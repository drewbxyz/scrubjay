import { M as require_jsx_runtime, i as TabsRoot, n as TabsPanel, r as TabsTab, t as TabsList$1 } from "../_libs/@base-ui/react+[...].mjs";
import { t as cva } from "../_libs/class-variance-authority+clsx.mjs";
import { t as cn } from "./utils-C_uf36nf.mjs";
import { t as Badge } from "./badge-DVIKFGgX.mjs";
import { a as TableHeader, i as TableHead, n as TableBody, o as TableRow, r as TableCell, t as Table } from "./table-D7HlH-tD.mjs";
import { n as Input$1, t as Button$1 } from "./input-CKH5UukU.mjs";
import { a as SelectValue, i as SelectTrigger, n as SelectContent, r as SelectItem, t as Select$1 } from "./select-C0G4MHuP.mjs";
import { t as Route } from "./deliveries-BEPu5jr2.mjs";
//#region node_modules/.nitro/vite/services/ssr/assets/deliveries-B6X69dyG.js
var import_jsx_runtime = require_jsx_runtime();
function Tabs$1({ className, orientation = "horizontal", ...props }) {
	return /* @__PURE__ */ (0, import_jsx_runtime.jsx)(TabsRoot, {
		"data-slot": "tabs",
		"data-orientation": orientation,
		className: cn("group/tabs flex gap-2 data-horizontal:flex-col", className),
		...props
	});
}
var tabsListVariants = cva("group/tabs-list inline-flex w-fit items-center justify-center rounded-lg p-[3px] text-muted-foreground group-data-horizontal/tabs:h-8 group-data-vertical/tabs:h-fit group-data-vertical/tabs:flex-col data-[variant=line]:rounded-none", {
	variants: { variant: {
		default: "bg-muted",
		line: "gap-1 bg-transparent"
	} },
	defaultVariants: { variant: "default" }
});
function TabsList({ className, variant = "default", ...props }) {
	return /* @__PURE__ */ (0, import_jsx_runtime.jsx)(TabsList$1, {
		"data-slot": "tabs-list",
		"data-variant": variant,
		className: cn(tabsListVariants({ variant }), className),
		...props
	});
}
function TabsTrigger({ className, ...props }) {
	return /* @__PURE__ */ (0, import_jsx_runtime.jsx)(TabsTab, {
		"data-slot": "tabs-trigger",
		className: cn("relative inline-flex h-[calc(100%-1px)] flex-1 items-center justify-center gap-1.5 rounded-md border border-transparent px-1.5 py-0.5 text-sm font-medium whitespace-nowrap text-foreground/60 transition-all group-data-vertical/tabs:w-full group-data-vertical/tabs:justify-start hover:text-foreground focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-1 focus-visible:outline-ring disabled:pointer-events-none disabled:opacity-50 has-data-[icon=inline-end]:pr-1 has-data-[icon=inline-start]:pl-1 aria-disabled:pointer-events-none aria-disabled:opacity-50 dark:text-muted-foreground dark:hover:text-foreground group-data-[variant=default]/tabs-list:data-active:shadow-sm group-data-[variant=line]/tabs-list:data-active:shadow-none [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4", "group-data-[variant=line]/tabs-list:bg-transparent group-data-[variant=line]/tabs-list:data-active:bg-transparent dark:group-data-[variant=line]/tabs-list:data-active:border-transparent dark:group-data-[variant=line]/tabs-list:data-active:bg-transparent", "data-active:bg-background data-active:text-foreground dark:data-active:border-input dark:data-active:bg-input/30 dark:data-active:text-foreground", "after:absolute after:bg-foreground after:opacity-0 after:transition-opacity group-data-horizontal/tabs:after:inset-x-0 group-data-horizontal/tabs:after:bottom-[-5px] group-data-horizontal/tabs:after:h-0.5 group-data-vertical/tabs:after:inset-y-0 group-data-vertical/tabs:after:-right-1 group-data-vertical/tabs:after:w-0.5 group-data-[variant=line]/tabs-list:data-active:after:opacity-100", className),
		...props
	});
}
function TabsContent({ className, ...props }) {
	return /* @__PURE__ */ (0, import_jsx_runtime.jsx)(TabsPanel, {
		"data-slot": "tabs-content",
		className: cn("flex-1 text-sm outline-none", className),
		...props
	});
}
var STATUS_VARIANT = {
	expired: "outline",
	failed: "destructive",
	sent: "default",
	suppressed: "secondary"
};
function DeliveriesPage() {
	const { deliveries, pending } = Route.useLoaderData();
	const navigate = Route.useNavigate();
	const search = Route.useSearch();
	return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
		className: "flex flex-col gap-4",
		children: [/* @__PURE__ */ (0, import_jsx_runtime.jsx)("h1", {
			className: "text-xl font-semibold",
			children: "Deliveries & pending alerts"
		}), /* @__PURE__ */ (0, import_jsx_runtime.jsxs)(Tabs$1, {
			defaultValue: "deliveries",
			children: [
				/* @__PURE__ */ (0, import_jsx_runtime.jsxs)(TabsList, { children: [/* @__PURE__ */ (0, import_jsx_runtime.jsx)(TabsTrigger, {
					value: "deliveries",
					children: "Deliveries"
				}), /* @__PURE__ */ (0, import_jsx_runtime.jsxs)(TabsTrigger, {
					value: "pending",
					children: [
						"Pending (",
						pending.alerts.length,
						")"
					]
				})] }),
				/* @__PURE__ */ (0, import_jsx_runtime.jsxs)(TabsContent, {
					className: "flex flex-col gap-4",
					value: "deliveries",
					children: [
						/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("form", {
							className: "flex flex-wrap gap-2",
							onSubmit: (event) => {
								event.preventDefault();
								const form = new FormData(event.currentTarget);
								const status = String(form.get("status") ?? "");
								navigate({ search: {
									alertId: String(form.get("alertId") ?? "") || void 0,
									channelId: String(form.get("channelId") ?? "") || void 0,
									offset: 0,
									status: status === "any" || status === "" ? void 0 : status
								} });
							},
							children: [
								/* @__PURE__ */ (0, import_jsx_runtime.jsx)(Input$1, {
									className: "w-48 font-mono",
									defaultValue: search.channelId ?? "",
									name: "channelId",
									placeholder: "channel id"
								}),
								/* @__PURE__ */ (0, import_jsx_runtime.jsx)(Input$1, {
									className: "w-48 font-mono",
									defaultValue: search.alertId ?? "",
									name: "alertId",
									placeholder: "alert id"
								}),
								/* @__PURE__ */ (0, import_jsx_runtime.jsxs)(Select$1, {
									defaultValue: search.status ?? "any",
									name: "status",
									children: [/* @__PURE__ */ (0, import_jsx_runtime.jsx)(SelectTrigger, {
										className: "w-36",
										children: /* @__PURE__ */ (0, import_jsx_runtime.jsx)(SelectValue, {})
									}), /* @__PURE__ */ (0, import_jsx_runtime.jsxs)(SelectContent, { children: [
										/* @__PURE__ */ (0, import_jsx_runtime.jsx)(SelectItem, {
											value: "any",
											children: "any status"
										}),
										/* @__PURE__ */ (0, import_jsx_runtime.jsx)(SelectItem, {
											value: "sent",
											children: "sent"
										}),
										/* @__PURE__ */ (0, import_jsx_runtime.jsx)(SelectItem, {
											value: "failed",
											children: "failed"
										}),
										/* @__PURE__ */ (0, import_jsx_runtime.jsx)(SelectItem, {
											value: "expired",
											children: "expired"
										}),
										/* @__PURE__ */ (0, import_jsx_runtime.jsx)(SelectItem, {
											value: "suppressed",
											children: "suppressed"
										})
									] })]
								}),
								/* @__PURE__ */ (0, import_jsx_runtime.jsx)(Button$1, {
									type: "submit",
									variant: "outline",
									children: "Filter"
								})
							]
						}),
						/* @__PURE__ */ (0, import_jsx_runtime.jsxs)(Table, { children: [/* @__PURE__ */ (0, import_jsx_runtime.jsx)(TableHeader, { children: /* @__PURE__ */ (0, import_jsx_runtime.jsxs)(TableRow, { children: [
							/* @__PURE__ */ (0, import_jsx_runtime.jsx)(TableHead, { children: "Status" }),
							/* @__PURE__ */ (0, import_jsx_runtime.jsx)(TableHead, { children: "Alert" }),
							/* @__PURE__ */ (0, import_jsx_runtime.jsx)(TableHead, { children: "Channel" }),
							/* @__PURE__ */ (0, import_jsx_runtime.jsx)(TableHead, { children: "Kind" }),
							/* @__PURE__ */ (0, import_jsx_runtime.jsx)(TableHead, { children: "Detail" }),
							/* @__PURE__ */ (0, import_jsx_runtime.jsx)(TableHead, { children: "Sent at" })
						] }) }), /* @__PURE__ */ (0, import_jsx_runtime.jsx)(TableBody, { children: deliveries.deliveries.map((delivery) => /* @__PURE__ */ (0, import_jsx_runtime.jsxs)(TableRow, { children: [
							/* @__PURE__ */ (0, import_jsx_runtime.jsx)(TableCell, { children: /* @__PURE__ */ (0, import_jsx_runtime.jsx)(Badge, {
								variant: STATUS_VARIANT[delivery.status],
								children: delivery.status
							}) }),
							/* @__PURE__ */ (0, import_jsx_runtime.jsx)(TableCell, {
								className: "font-mono text-xs",
								children: delivery.alertId
							}),
							/* @__PURE__ */ (0, import_jsx_runtime.jsx)(TableCell, {
								className: "font-mono text-xs",
								children: delivery.channelId
							}),
							/* @__PURE__ */ (0, import_jsx_runtime.jsx)(TableCell, { children: delivery.kind }),
							/* @__PURE__ */ (0, import_jsx_runtime.jsx)(TableCell, { children: delivery.detail ?? "—" }),
							/* @__PURE__ */ (0, import_jsx_runtime.jsx)(TableCell, { children: delivery.sentAt ?? "—" })
						] }, delivery.id)) })] }),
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
								disabled: !deliveries.hasMore,
								onClick: () => void navigate({ search: (prev) => ({
									...prev,
									offset: search.offset + 50
								}) }),
								variant: "outline",
								children: "Next"
							})]
						})
					]
				}),
				/* @__PURE__ */ (0, import_jsx_runtime.jsx)(TabsContent, {
					value: "pending",
					children: /* @__PURE__ */ (0, import_jsx_runtime.jsxs)(Table, { children: [/* @__PURE__ */ (0, import_jsx_runtime.jsx)(TableHeader, { children: /* @__PURE__ */ (0, import_jsx_runtime.jsxs)(TableRow, { children: [
						/* @__PURE__ */ (0, import_jsx_runtime.jsx)(TableHead, { children: "Species" }),
						/* @__PURE__ */ (0, import_jsx_runtime.jsx)(TableHead, { children: "Where" }),
						/* @__PURE__ */ (0, import_jsx_runtime.jsx)(TableHead, { children: "Channel" }),
						/* @__PURE__ */ (0, import_jsx_runtime.jsx)(TableHead, { children: "Observed" }),
						/* @__PURE__ */ (0, import_jsx_runtime.jsx)(TableHead, { children: "Queued" }),
						/* @__PURE__ */ (0, import_jsx_runtime.jsx)(TableHead, { children: "Flags" })
					] }) }), /* @__PURE__ */ (0, import_jsx_runtime.jsx)(TableBody, { children: pending.alerts.map((alert) => /* @__PURE__ */ (0, import_jsx_runtime.jsxs)(TableRow, { children: [
						/* @__PURE__ */ (0, import_jsx_runtime.jsxs)(TableCell, { children: [
							alert.comName,
							" ",
							/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("span", {
								className: "text-neutral-500",
								children: [
									"(",
									alert.speciesCode,
									")"
								]
							})
						] }),
						/* @__PURE__ */ (0, import_jsx_runtime.jsxs)(TableCell, { children: [
							alert.locationName,
							" · ",
							alert.county,
							", ",
							alert.state
						] }),
						/* @__PURE__ */ (0, import_jsx_runtime.jsx)(TableCell, {
							className: "font-mono text-xs",
							children: alert.channelId
						}),
						/* @__PURE__ */ (0, import_jsx_runtime.jsx)(TableCell, { children: alert.obsDt }),
						/* @__PURE__ */ (0, import_jsx_runtime.jsx)(TableCell, { children: alert.createdAt }),
						/* @__PURE__ */ (0, import_jsx_runtime.jsxs)(TableCell, {
							className: "flex gap-1",
							children: [alert.isPrivate ? /* @__PURE__ */ (0, import_jsx_runtime.jsx)(Badge, {
								variant: "outline",
								children: "private"
							}) : null, alert.recentlyConfirmed ? /* @__PURE__ */ (0, import_jsx_runtime.jsx)(Badge, {
								variant: "outline",
								children: "confirmed"
							}) : null]
						})
					] }, `${alert.channelId}/${alert.subId}/${alert.speciesCode}`)) })] })
				})
			]
		})]
	});
}
//#endregion
export { DeliveriesPage as component };
