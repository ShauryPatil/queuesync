import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { createQueueSyncApiApp } from "../server/_core/app";
import { registerRealtimeGateway } from "../server/realtime";

const server = createServer(createQueueSyncApiApp());
// Realtime is best-effort during serverless cold start. A missing or temporarily
// unavailable relay must not make ordinary HTTP API routes (including sign-in)
// fail to initialize.
void registerRealtimeGateway(server).catch(error => {
  console.error("[Realtime] Gateway initialization failed; HTTP API remains available.", error);
});

// Vercel invokes Node functions with (request, response); exporting the raw
// Server object is not a valid function handler. Forward the request through
// the shared server so Express middleware and any attached upgrade listeners
// continue to use the same instance.
export default function handler(request: IncomingMessage, response: ServerResponse) {
  server.emit("request", request, response);
}
