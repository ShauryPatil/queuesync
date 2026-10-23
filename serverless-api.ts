import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { createQueueSyncApiApp } from "./server/_core/app";
import { registerRealtimeGateway } from "./server/realtime";

const server = createServer(createQueueSyncApiApp());

// Realtime is best-effort during serverless cold start. A missing or temporarily
// unavailable relay must not make ordinary HTTP API routes (including sign-in)
// fail to initialize.
void registerRealtimeGateway(server).catch(error => {
  console.error("[Realtime] Gateway initialization failed; HTTP API remains available.", error);
});

// Vercel invokes Node functions with (request, response). Forward the request
// through the shared server so Express and Socket.IO use the same instance.
export default function handler(request: IncomingMessage, response: ServerResponse) {
  server.emit("request", request, response);
}
