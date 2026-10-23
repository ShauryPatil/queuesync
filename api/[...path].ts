// The build generates a bundled ESM module from the TypeScript backend graph.
// Keeping this import explicit lets Vercel trace and package the generated file.
export { default } from "../serverless-api.js";
