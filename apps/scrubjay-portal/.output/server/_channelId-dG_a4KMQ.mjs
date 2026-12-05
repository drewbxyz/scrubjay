import { o as __toESM } from "./_runtime.mjs";
import { M as require_jsx_runtime, N as require_react, a as AlertDialogTrigger$1, c as DialogPopup, d as DialogBackdrop, f as AlertDialogRoot, l as DialogDescription, o as DialogTitle, s as DialogPortal, u as DialogClose } from "./_libs/@base-ui/react+[...].mjs";
import { p as useRouter } from "./_libs/@tanstack/react-router+[...].mjs";
import { n as createServerFn } from "./_ssr/ssr.mjs";
import { t as createSsrRpc } from "./_ssr/createSsrRpc-C0Mfoaa2.mjs";
import { h as object } from "./_libs/zod.mjs";
import { g as stateCodeSchema } from "./_ssr/bot-api-BQh7bCqF.mjs";
import { t as cn } from "./_ssr/utils-C_uf36nf.mjs";
import { t as Badge } from "./_ssr/badge-DVIKFGgX.mjs";
import { i as CardTitle, n as CardContent, r as CardHeader, t as Card } from "./_ssr/card-3JVjv7XF.mjs";
import { a as TableHeader, i as TableHead, n as TableBody, o as TableRow, r as TableCell, t as Table } from "./_ssr/table-D7HlH-tD.mjs";
import { a as updateSubscription, n as deleteSubscription, t as createSubscription } from "./_ssr/subscriptions-BQk2DWD2.mjs";
import { n as addFilter, r as removeFilter, t as Route } from "./_channelId-DdxqTZrh.mjs";
import { n as Input$1, t as Button$1 } from "./_ssr/input-CKH5UukU.mjs";
import { a as SelectValue, i as SelectTrigger, n as SelectContent, r as SelectItem, t as Select$1 } from "./_ssr/select-C0G4MHuP.mjs";
import { n as toast } from "./_libs/sonner.mjs";
//#region node_modules/.nitro/vite/services/ssr/assets/_channelId-dG_a4KMQ.js
var import_react = /* @__PURE__ */ __toESM(require_react());
var import_jsx_runtime = require_jsx_runtime();
function Label({ className, ...props }) {
	return /* @__PURE__ */ (0, import_jsx_runtime.jsx)("label", {
		"data-slot": "label",
		className: cn("flex items-center gap-2 text-sm leading-none font-medium select-none group-data-[disabled=true]:pointer-events-none group-data-[disabled=true]:opacity-50 peer-disabled:cursor-not-allowed peer-disabled:opacity-50", className),
		...props
	});
}
var countiesInputSchema = object({ stateCode: stateCodeSchema });
var fetchCounties = createServerFn({ method: "GET" }).validator(countiesInputSchema).handler(createSsrRpc("1505398656a116348f5375036a0734399df646f90b4d37c6593a0c3edca4d97c"));
function AddSubscriptionForm({ onSubmit }) {
	const [busy, setBusy] = (0, import_react.useState)(false);
	const [counties, setCounties] = (0, import_react.useState)([]);
	const [county, setCounty] = (0, import_react.useState)("*");
	const [stateCode, setStateCode] = (0, import_react.useState)("");
	async function loadCounties(nextState) {
		setStateCode(nextState);
		setCounty("*");
		setCounties([]);
		if (!/^[A-Z]{2}-[A-Z0-9]{1,10}$/.test(nextState)) return;
		try {
			const response = await fetchCounties({ data: { stateCode: nextState } });
			setCounties(response.counties);
		} catch (error) {
			toast.error(error.message);
		}
	}
	return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("form", {
		className: "flex flex-wrap items-end gap-3",
		onSubmit: (event) => {
			event.preventDefault();
			const regionCode = county === "*" ? stateCode : county;
			if (!regionCode) return;
			setBusy(true);
			onSubmit(regionCode).finally(() => setBusy(false));
		},
		children: [
			/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
				className: "flex flex-col gap-1",
				children: [/* @__PURE__ */ (0, import_jsx_runtime.jsx)(Label, {
					htmlFor: "stateCode",
					children: "State (e.g. US-CA)"
				}), /* @__PURE__ */ (0, import_jsx_runtime.jsx)(Input$1, {
					className: "w-32 font-mono uppercase",
					id: "stateCode",
					onChange: (event) => void loadCounties(event.target.value.toUpperCase()),
					placeholder: "US-CA",
					value: stateCode
				})]
			}),
			/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
				className: "flex flex-col gap-1",
				children: [/* @__PURE__ */ (0, import_jsx_runtime.jsx)(Label, { children: "County" }), /* @__PURE__ */ (0, import_jsx_runtime.jsxs)(Select$1, {
					onValueChange: (value) => setCounty(value ?? "*"),
					value: county,
					children: [/* @__PURE__ */ (0, import_jsx_runtime.jsx)(SelectTrigger, {
						className: "w-56",
						children: /* @__PURE__ */ (0, import_jsx_runtime.jsx)(SelectValue, {})
					}), /* @__PURE__ */ (0, import_jsx_runtime.jsxs)(SelectContent, { children: [/* @__PURE__ */ (0, import_jsx_runtime.jsx)(SelectItem, {
						value: "*",
						children: "Statewide"
					}), counties.map((item) => /* @__PURE__ */ (0, import_jsx_runtime.jsx)(SelectItem, {
						value: item.code,
						children: item.name
					}, item.code))] })]
				})]
			}),
			/* @__PURE__ */ (0, import_jsx_runtime.jsx)(Button$1, {
				disabled: busy || stateCode.length === 0,
				type: "submit",
				children: "Add subscription"
			})
		]
	});
}
function AlertDialog$1({ ...props }) {
	return /* @__PURE__ */ (0, import_jsx_runtime.jsx)(AlertDialogRoot, {
		"data-slot": "alert-dialog",
		...props
	});
}
function AlertDialogTrigger({ ...props }) {
	return /* @__PURE__ */ (0, import_jsx_runtime.jsx)(AlertDialogTrigger$1, {
		"data-slot": "alert-dialog-trigger",
		...props
	});
}
function AlertDialogPortal({ ...props }) {
	return /* @__PURE__ */ (0, import_jsx_runtime.jsx)(DialogPortal, {
		"data-slot": "alert-dialog-portal",
		...props
	});
}
function AlertDialogOverlay({ className, ...props }) {
	return /* @__PURE__ */ (0, import_jsx_runtime.jsx)(DialogBackdrop, {
		"data-slot": "alert-dialog-overlay",
		className: cn("fixed inset-0 isolate z-50 bg-black/10 duration-100 supports-backdrop-filter:backdrop-blur-xs data-open:animate-in data-open:fade-in-0 data-closed:animate-out data-closed:fade-out-0", className),
		...props
	});
}
function AlertDialogContent({ className, size = "default", ...props }) {
	return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)(AlertDialogPortal, { children: [/* @__PURE__ */ (0, import_jsx_runtime.jsx)(AlertDialogOverlay, {}), /* @__PURE__ */ (0, import_jsx_runtime.jsx)(DialogPopup, {
		"data-slot": "alert-dialog-content",
		"data-size": size,
		className: cn("group/alert-dialog-content fixed top-1/2 left-1/2 z-50 grid w-full -translate-x-1/2 -translate-y-1/2 gap-4 rounded-xl bg-popover p-4 text-popover-foreground ring-1 ring-foreground/10 duration-100 outline-none data-[size=default]:max-w-xs data-[size=sm]:max-w-xs data-[size=default]:sm:max-w-sm data-open:animate-in data-open:fade-in-0 data-open:zoom-in-95 data-closed:animate-out data-closed:fade-out-0 data-closed:zoom-out-95", className),
		...props
	})] });
}
function AlertDialogHeader({ className, ...props }) {
	return /* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", {
		"data-slot": "alert-dialog-header",
		className: cn("grid grid-rows-[auto_1fr] place-items-center gap-1.5 text-center has-data-[slot=alert-dialog-media]:grid-rows-[auto_auto_1fr] has-data-[slot=alert-dialog-media]:gap-x-4 sm:group-data-[size=default]/alert-dialog-content:place-items-start sm:group-data-[size=default]/alert-dialog-content:text-left sm:group-data-[size=default]/alert-dialog-content:has-data-[slot=alert-dialog-media]:grid-rows-[auto_1fr]", className),
		...props
	});
}
function AlertDialogFooter({ className, ...props }) {
	return /* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", {
		"data-slot": "alert-dialog-footer",
		className: cn("-mx-4 -mb-4 flex flex-col-reverse gap-2 rounded-b-xl border-t bg-muted/50 p-4 group-data-[size=sm]/alert-dialog-content:grid group-data-[size=sm]/alert-dialog-content:grid-cols-2 sm:flex-row sm:justify-end", className),
		...props
	});
}
function AlertDialogTitle({ className, ...props }) {
	return /* @__PURE__ */ (0, import_jsx_runtime.jsx)(DialogTitle, {
		"data-slot": "alert-dialog-title",
		className: cn("font-heading text-base font-medium sm:group-data-[size=default]/alert-dialog-content:group-has-data-[slot=alert-dialog-media]/alert-dialog-content:col-start-2", className),
		...props
	});
}
function AlertDialogDescription({ className, ...props }) {
	return /* @__PURE__ */ (0, import_jsx_runtime.jsx)(DialogDescription, {
		"data-slot": "alert-dialog-description",
		className: cn("text-sm text-balance text-muted-foreground md:text-pretty *:[a]:underline *:[a]:underline-offset-3 *:[a]:hover:text-foreground", className),
		...props
	});
}
function AlertDialogAction({ className, variant = "default", size = "default", ...props }) {
	return /* @__PURE__ */ (0, import_jsx_runtime.jsx)(DialogClose, {
		"data-slot": "alert-dialog-action",
		className: cn(className),
		render: /* @__PURE__ */ (0, import_jsx_runtime.jsx)(Button$1, {
			variant,
			size
		}),
		...props
	});
}
function AlertDialogCancel({ className, variant = "outline", size = "default", ...props }) {
	return /* @__PURE__ */ (0, import_jsx_runtime.jsx)(DialogClose, {
		"data-slot": "alert-dialog-cancel",
		className: cn(className),
		render: /* @__PURE__ */ (0, import_jsx_runtime.jsx)(Button$1, {
			variant,
			size
		}),
		...props
	});
}
function ConfirmButton({ confirmTitle, description, label, onConfirm, variant = "destructive" }) {
	return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)(AlertDialog$1, { children: [/* @__PURE__ */ (0, import_jsx_runtime.jsx)(AlertDialogTrigger, {
		render: /* @__PURE__ */ (0, import_jsx_runtime.jsx)(Button$1, {
			size: "sm",
			variant
		}),
		children: label
	}), /* @__PURE__ */ (0, import_jsx_runtime.jsxs)(AlertDialogContent, { children: [/* @__PURE__ */ (0, import_jsx_runtime.jsxs)(AlertDialogHeader, { children: [/* @__PURE__ */ (0, import_jsx_runtime.jsx)(AlertDialogTitle, { children: confirmTitle }), description ? /* @__PURE__ */ (0, import_jsx_runtime.jsx)(AlertDialogDescription, { children: description }) : null] }), /* @__PURE__ */ (0, import_jsx_runtime.jsxs)(AlertDialogFooter, { children: [/* @__PURE__ */ (0, import_jsx_runtime.jsx)(AlertDialogCancel, { children: "Cancel" }), /* @__PURE__ */ (0, import_jsx_runtime.jsx)(AlertDialogAction, {
		onClick: onConfirm,
		children: "Confirm"
	})] })] })] });
}
function ChannelDetail() {
	const { channel, filters, subscriptions } = Route.useLoaderData();
	const { channelId } = Route.useParams();
	const router = useRouter();
	const [newFilter, setNewFilter] = (0, import_react.useState)("");
	async function run(action, success) {
		try {
			await action();
			toast.success(success);
			await router.invalidate();
		} catch (error) {
			toast.error(error.message);
		}
	}
	return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
		className: "flex flex-col gap-6",
		children: [
			/* @__PURE__ */ (0, import_jsx_runtime.jsx)("h1", {
				className: "text-xl font-semibold",
				children: channel ? `#${channel.name} · ${channel.guildName}` : `Channel ${channelId}`
			}),
			/* @__PURE__ */ (0, import_jsx_runtime.jsxs)(Card, { children: [/* @__PURE__ */ (0, import_jsx_runtime.jsx)(CardHeader, { children: /* @__PURE__ */ (0, import_jsx_runtime.jsx)(CardTitle, { children: "Subscriptions" }) }), /* @__PURE__ */ (0, import_jsx_runtime.jsxs)(CardContent, {
				className: "flex flex-col gap-4",
				children: [/* @__PURE__ */ (0, import_jsx_runtime.jsxs)(Table, { children: [/* @__PURE__ */ (0, import_jsx_runtime.jsx)(TableHeader, { children: /* @__PURE__ */ (0, import_jsx_runtime.jsxs)(TableRow, { children: [
					/* @__PURE__ */ (0, import_jsx_runtime.jsx)(TableHead, { children: "State" }),
					/* @__PURE__ */ (0, import_jsx_runtime.jsx)(TableHead, { children: "County" }),
					/* @__PURE__ */ (0, import_jsx_runtime.jsx)(TableHead, { children: "Status" }),
					/* @__PURE__ */ (0, import_jsx_runtime.jsx)(TableHead, { children: "Updated" }),
					/* @__PURE__ */ (0, import_jsx_runtime.jsx)(TableHead, {
						className: "text-right",
						children: "Actions"
					})
				] }) }), /* @__PURE__ */ (0, import_jsx_runtime.jsx)(TableBody, { children: subscriptions.subscriptions.map((sub) => /* @__PURE__ */ (0, import_jsx_runtime.jsxs)(TableRow, { children: [
					/* @__PURE__ */ (0, import_jsx_runtime.jsx)(TableCell, {
						className: "font-mono",
						children: sub.stateCode
					}),
					/* @__PURE__ */ (0, import_jsx_runtime.jsx)(TableCell, {
						className: "font-mono",
						children: sub.countyCode === "*" ? "statewide" : sub.countyCode
					}),
					/* @__PURE__ */ (0, import_jsx_runtime.jsx)(TableCell, { children: /* @__PURE__ */ (0, import_jsx_runtime.jsx)(Badge, {
						variant: sub.active ? "default" : "outline",
						children: sub.active ? "active" : "paused"
					}) }),
					/* @__PURE__ */ (0, import_jsx_runtime.jsx)(TableCell, { children: sub.lastUpdated }),
					/* @__PURE__ */ (0, import_jsx_runtime.jsxs)(TableCell, {
						className: "flex justify-end gap-2",
						children: [/* @__PURE__ */ (0, import_jsx_runtime.jsx)(Button$1, {
							onClick: () => void run(() => updateSubscription({ data: {
								active: !sub.active,
								channelId,
								countyCode: sub.countyCode,
								stateCode: sub.stateCode
							} }), sub.active ? "Subscription paused" : "Subscription resumed"),
							size: "sm",
							variant: "outline",
							children: sub.active ? "Pause" : "Resume"
						}), /* @__PURE__ */ (0, import_jsx_runtime.jsx)(ConfirmButton, {
							confirmTitle: `Delete ${sub.stateCode}/${sub.countyCode}?`,
							description: "The channel will stop receiving alerts for this region.",
							label: "Delete",
							onConfirm: () => void run(() => deleteSubscription({ data: {
								channelId,
								countyCode: sub.countyCode,
								stateCode: sub.stateCode
							} }), "Subscription deleted")
						})]
					})
				] }, `${sub.stateCode}/${sub.countyCode}`)) })] }), /* @__PURE__ */ (0, import_jsx_runtime.jsx)(AddSubscriptionForm, { onSubmit: (regionCode) => run(() => createSubscription({ data: {
					channelId,
					regionCode
				} }), "Subscription created") })]
			})] }),
			/* @__PURE__ */ (0, import_jsx_runtime.jsxs)(Card, { children: [/* @__PURE__ */ (0, import_jsx_runtime.jsx)(CardHeader, { children: /* @__PURE__ */ (0, import_jsx_runtime.jsx)(CardTitle, { children: "Species filters" }) }), /* @__PURE__ */ (0, import_jsx_runtime.jsxs)(CardContent, {
				className: "flex flex-col gap-4",
				children: [filters.filters.length === 0 ? /* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", {
					className: "text-sm text-neutral-400",
					children: "No filters for this channel."
				}) : /* @__PURE__ */ (0, import_jsx_runtime.jsx)("ul", {
					className: "flex flex-col gap-2",
					children: filters.filters.map((filter) => /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("li", {
						className: "flex items-center justify-between",
						children: [/* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { children: filter.commonName }), /* @__PURE__ */ (0, import_jsx_runtime.jsx)(ConfirmButton, {
							confirmTitle: `Remove filter "${filter.commonName}"?`,
							label: "Remove",
							onConfirm: () => void run(() => removeFilter({ data: {
								channelId,
								commonName: filter.commonName
							} }), "Filter removed"),
							variant: "outline"
						})]
					}, filter.commonName))
				}), /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("form", {
					className: "flex gap-2",
					onSubmit: (event) => {
						event.preventDefault();
						if (newFilter.trim().length === 0) return;
						run(() => addFilter({ data: {
							channelId,
							commonName: newFilter.trim()
						} }), "Filter added").then(() => setNewFilter(""));
					},
					children: [/* @__PURE__ */ (0, import_jsx_runtime.jsx)(Input$1, {
						className: "w-64",
						onChange: (event) => setNewFilter(event.target.value),
						placeholder: "Common name, e.g. Rock Pigeon",
						value: newFilter
					}), /* @__PURE__ */ (0, import_jsx_runtime.jsx)(Button$1, {
						type: "submit",
						variant: "outline",
						children: "Add filter"
					})]
				})]
			})] })
		]
	});
}
//#endregion
export { ChannelDetail as component };
