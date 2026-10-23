import { createServer } from "node:http";
import { createQueueSyncApiApp } from "../server/_core/app";
import { registerRealtimeGateway } from "../server/realtime";

const server = createServer(createQueueSyncApiApp());
await registerRealtimeGateway(server);

// Vercel routes /api/*, including WebSocket upgrades, through this function.
export default server;
