// tRPC procedures add a path segment after /api/trpc, so they need a nested
// Vercel function entry point that forwards to the same Express application.
export { default } from "../../serverless-api.js";
