const configuredCookieSecret = process.env.JWT_SECRET;

if (process.env.NODE_ENV === "production" && !configuredCookieSecret) {
  throw new Error("JWT_SECRET must be configured before starting QueueSync in production.");
}

export const ENV = {
  cookieSecret: configuredCookieSecret ?? "dev-secret-key-change-in-production-32b",
  databaseUrl: process.env.SUPABASE_DB_URL ?? "",
  supabaseUrl: process.env.SUPABASE_URL ?? process.env.VITE_SUPABASE_URL ?? "",
  supabasePublishableKey: process.env.SUPABASE_PUBLISHABLE_KEY ?? process.env.VITE_SUPABASE_PUBLISHABLE_KEY ?? "",
  supabaseServiceRoleKey: process.env.SUPABASE_SECRET_KEY ?? process.env.SUPABASE_SERVICE_ROLE_KEY ?? "",
  isProduction: process.env.NODE_ENV === "production",
};
