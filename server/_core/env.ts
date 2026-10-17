const configuredCookieSecret = process.env.JWT_SECRET;

if (process.env.NODE_ENV === "production" && !configuredCookieSecret) {
  throw new Error("JWT_SECRET must be configured before starting QueueSync in production.");
}

export const ENV = {
  appId: process.env.VITE_APP_ID ?? "dev-app-id",
  cookieSecret: configuredCookieSecret ?? "dev-secret-key-change-in-production-32b",
  databaseUrl: process.env.SUPABASE_DB_URL ?? "",
  supabaseUrl: process.env.SUPABASE_URL ?? process.env.VITE_SUPABASE_URL ?? "",
  supabasePublishableKey: process.env.SUPABASE_PUBLISHABLE_KEY ?? process.env.VITE_SUPABASE_PUBLISHABLE_KEY ?? "",
  oAuthServerUrl: process.env.OAUTH_SERVER_URL ?? "",
  ownerOpenId: process.env.OWNER_OPEN_ID ?? "",
  isProduction: process.env.NODE_ENV === "production",
  forgeApiUrl: process.env.BUILT_IN_FORGE_API_URL ?? "",
  forgeApiKey: process.env.BUILT_IN_FORGE_API_KEY ?? "",
};
