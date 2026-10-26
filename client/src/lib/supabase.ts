import { createClient } from "@supabase/supabase-js";

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
const supabasePublishableKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;
export const isSupabaseConfigured = Boolean(supabaseUrl && supabasePublishableKey);

const AUTH_REQUEST_TIMEOUT_MS = 15_000;
const SESSION_EXCHANGE_TIMEOUT_MS = 20_000;

async function fetchWithTimeout(
  input: RequestInfo | URL,
  init: RequestInit | undefined,
  timeoutMs: number,
  timeoutMessage: string,
) {
  const controller = new AbortController();
  const requestSignal = init?.signal ?? (typeof Request !== "undefined" && input instanceof Request ? input.signal : undefined);
  let timedOut = false;
  const abortWithRequest = () => controller.abort(requestSignal?.reason);

  if (requestSignal?.aborted) abortWithRequest();
  else requestSignal?.addEventListener("abort", abortWithRequest, { once: true });

  const timeout = globalThis.setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);

  try {
    return await globalThis.fetch(input, { ...init, signal: controller.signal });
  } catch (error) {
    if (timedOut) throw new Error(timeoutMessage);
    throw error;
  } finally {
    globalThis.clearTimeout(timeout);
    requestSignal?.removeEventListener("abort", abortWithRequest);
  }
}

export const supabase = isSupabaseConfigured
  ? createClient(supabaseUrl, supabasePublishableKey, {
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
      global: {
        // Mobile connections can stall without rejecting, leaving the sign-in UI
        // in its pending state indefinitely. Bound each Supabase network request.
        fetch: (input, init) => fetchWithTimeout(
          input,
          init,
          AUTH_REQUEST_TIMEOUT_MS,
          "Supabase is taking too long to respond. Check your connection and try again.",
        ),
      },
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
  const response = await fetchWithTimeout(
    `${url}/auth/v1/settings`,
    { headers: { apikey: key } },
    AUTH_REQUEST_TIMEOUT_MS,
    "Supabase did not respond in time. Check your connection and try again.",
  );
  if (!response.ok) throw new Error("Could not check the Supabase email confirmation setting.");
  const settings = await response.json() as { mailer_autoconfirm?: boolean };
  return settings.mailer_autoconfirm === true;
}

export async function exchangeSupabaseSession(accessToken: string) {
  const apiBaseUrl = (import.meta.env.VITE_API_BASE_URL ?? window.location.origin).replace(/\/$/, "");
  const response = await fetchWithTimeout(
    `${apiBaseUrl}/api/auth/supabase-session`,
    {
      method: "POST",
      credentials: "include",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ accessToken }),
    },
    SESSION_EXCHANGE_TIMEOUT_MS,
    "QueueSync did not respond in time. Check your connection and try signing in again.",
  );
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
