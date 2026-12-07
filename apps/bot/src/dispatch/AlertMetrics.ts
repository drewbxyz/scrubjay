import { Metric } from "effect";

const alertOutcomes = Metric.counter("scrubjay.dispatch.alerts", {
  attributes: { unit: "{alert}" },
  description: "Alert delivery outcomes by status",
});

export const alertsWithStatus = (
  status: "sent" | "failed" | "transient" | "suppressed",
) => Metric.withAttributes(alertOutcomes, { status });

export const suppressedAlerts = alertsWithStatus("suppressed");

export const queueDepth = Metric.gauge("scrubjay.dispatch.queue.depth", {
  description: "Pending alerts at the start of each dispatch tick",
});
