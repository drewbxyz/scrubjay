import { createServer } from "node:http";
import { NodeHttpServer, NodeRuntime } from "@effect/platform-node";
import { Config, Layer } from "effect";
import { HttpRouter } from "effect/http";
import { AppLive, routerConfig } from "./app.ts";

const ServerLive = NodeHttpServer.layerConfig(createServer, {
  port: Config.Port("TEST_API_PORT").pipe(Config.withDefault(8080)),
});

const MainLive = HttpRouter.serve(AppLive, {
  disableLogger: true,
  routerConfig,
}).pipe(Layer.provide(ServerLive));

NodeRuntime.runMain(Layer.launch(MainLive));
