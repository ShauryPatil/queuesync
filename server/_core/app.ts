import express from "express";
import { createExpressMiddleware } from "@trpc/server/adapters/express";
import { registerOAuthRoutes } from "./oauth";
import { registerSupabaseAuthRoutes } from "./supabaseAuth";
import { registerApiCors } from "./cors";
import { registerStorageProxy } from "./storageProxy";
import { appRouter } from "../routers";
import { createContext } from "./context";

/** Creates the shared HTTP API app for local Node and Vercel Function runtimes. */
export function createQueueSyncApiApp() {
  const app = express();
  registerApiCors(app);
  app.use(express.json({ limit: "4mb" }));
  app.use(express.urlencoded({ limit: "4mb", extended: true }));
  registerStorageProxy(app);
  registerOAuthRoutes(app);
  registerSupabaseAuthRoutes(app);
  app.get("/api/health", (_req, res) => res.status(200).json({ ok: true }));
  app.use(
    "/api/trpc",
    createExpressMiddleware({ router: appRouter, createContext })
  );
  app.use("/api", (_req, res) => res.status(404).json({ error: "API route not found." }));
  return app;
}
