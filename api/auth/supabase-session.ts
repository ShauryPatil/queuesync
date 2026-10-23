// Vercel's root-level API catch-all does not route multi-segment paths.
// Forward this nested auth endpoint to the shared Express application.
export { default } from "../../serverless-api.js";
