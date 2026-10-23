import { createClient } from "@supabase/supabase-js";

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
const supabasePublishableKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;
export const isSupabaseConfigured = Boolean(supabaseUrl && supabasePublishableKey);

export const supabase = isSupabaseConfigured
  ? createClient(supabaseUrl, supabasePublishableKey, {
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
    })
  : null;

function requireSupabase() {
  if (!supabase || !supabaseUrl || !supabasePublishableKey) {
    throw new Error("QueueSync sign-in is not configured. Add VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY to the Vercel project, then redeploy.");
  }
  return { client: supabase, url: supabaseUrl, key: supabasePublishableKey };
}

export async function isEmailConfirmationDisabled() {
  const { url, key } = requireSupabase();
  const response = await fetch(`${url}/auth/v1/settings`, {
    headers: { apikey: key },
  });
  if (!response.ok) throw new Error("Could not check the Supabase email confirmation setting.");
  const settings = await response.json() as { mailer_autoconfirm?: boolean };
  return settings.mailer_autoconfirm === true;
}

export async function exchangeSupabaseSession(accessToken: string) {
  const apiBaseUrl = (import.meta.env.VITE_API_BASE_URL ?? window.location.origin).replace(/\/$/, "");
  const response = await fetch(`${apiBaseUrl}/api/auth/supabase-session`, {
    method: "POST",
    credentials: "include",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ accessToken }),
  });
  if (!response.ok) {
    const payload = await response.json().catch(() => null) as { error?: string } | null;
    if (response.status === 404) {
      throw new Error("QueueSync API routes were not found on this deployment. Check that Vercel built the repository root and deployed its API function, then redeploy.");
    }
    throw new Error(payload?.error || "Could not establish a QueueSync session.");
  }
}

export function getSupabaseClient() {
  return requireSupabase().client;
}
