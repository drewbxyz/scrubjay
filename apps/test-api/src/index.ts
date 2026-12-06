import { createServer } from "node:http";
import { NodeHttpServer, NodeRuntime } from "@effect/platform-node";
import { Layer } from "effect";
import { HttpRouter } from "effect/http";
import { AppLive, routerConfig } from "./app.ts";

const port = 8080;
const ServerLive = HttpRouter.serve(AppLive, {
  disableLogger: true,
  routerConfig,
}).pipe(Layer.provide(NodeHttpServer.layer(createServer, { port })));

NodeRuntime.runMain(Layer.launch(ServerLive));
