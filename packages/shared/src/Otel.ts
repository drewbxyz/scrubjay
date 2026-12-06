import { Config, Effect, Layer, Schema } from "effect";
import { FetchHttpClient } from "effect/http";
import { Otlp } from "effect/observability";

export const layer = (defaultServiceName: string) =>
  Layer.unwrap(
    Effect.gen(function* () {
      const endpoint = yield* Config.String("OTEL_EXPORTER_OTLP_ENDPOINT").pipe(
        Config.withDefault(""),
      );
      if (!endpoint.trim()) {
        return Layer.empty;
      }

      const serviceName = yield* Config.String("OTEL_SERVICE_NAME").pipe(
        Config.withDefault(defaultServiceName),
      );
      const headers = yield* Config.Record(
        Schema.String,
        Schema.StringFromUriComponent,
        "OTEL_EXPORTER_OTLP_HEADERS",
      ).pipe(Config.withDefault(undefined));

      return Otlp.layerProtobuf({
        baseUrl: endpoint.trim(),
        headers,
        resource: { serviceName: serviceName.trim() || defaultServiceName },
      }).pipe(Layer.provide(FetchHttpClient.layer));
    }),
  );
