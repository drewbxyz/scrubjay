import { once } from "node:events";
import type { Server } from "node:net";

export async function listen(server: Server) {
  await once(server.listen(0, "127.0.0.1"), "listening");
  const address = server.address();
  if (!address || typeof address === "string")
    throw new Error("Missing fixture port");
  return address.port;
}
