import { Metric } from "effect";

export const alertOutcomes = Metric.counter("scrubjay.dispatch.alerts", {
  attributes: { unit: "{alert}" },
  description: "Alert delivery outcomes by status",
});

export const queueDepth = Metric.gauge("scrubjay.dispatch.queue.depth", {
  description: "Pending alerts at the start of each dispatch tick",
});
