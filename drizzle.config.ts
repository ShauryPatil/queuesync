import { defineConfig } from "drizzle-kit";

const connectionString = process.env.SUPABASE_DB_URL;
if (!connectionString) {
  throw new Error("SUPABASE_DB_URL is required to run drizzle commands");
}

export default defineConfig({
  schema: "./drizzle/schema.postgres.ts",
  out: "./drizzle/pg-generated",
  dialect: "postgresql",
  dbCredentials: {
    url: connectionString,
  },
});
