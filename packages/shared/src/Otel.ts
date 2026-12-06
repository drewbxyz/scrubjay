import { Config, Layer } from "effect";
import { FetchHttpClient } from "effect/http";
import { Otlp, OtlpSerialization } from "effect/observability";

export const layer = (defaultServiceName: string) =>
  Layer.unwrap(
    Config.String("OTEL_SERVICE_NAME").pipe(
      Config.withDefault(defaultServiceName),
      Config.map((serviceName) =>
        Otlp.layerFromConfig({
          resource: { serviceName: serviceName.trim() || defaultServiceName },
        }),
      ),
    ),
  ).pipe(
    Layer.provide([OtlpSerialization.layerProtobuf, FetchHttpClient.layer]),
  );
