import { COOKIE_NAME, ONE_YEAR_MS } from "@shared/const";
import type { Express, Request, Response } from "express";
import * as db from "../db";
import { ENV } from "./env";
import { getSessionCookieOptions } from "./cookies";
import { sdk } from "./sdk";

type SupabaseAuthUser = {
  id: string;
  email?: string | null;
  user_metadata?: Record<string, unknown> | null;
};

function getDisplayName(user: SupabaseAuthUser) {
  const metadata = user.user_metadata ?? {};
  const candidate = metadata.full_name ?? metadata.name ?? metadata.display_name;
  return typeof candidate === "string" && candidate.trim() ? candidate.trim().slice(0, 160) : null;
}

export function registerSupabaseAuthRoutes(app: Express) {
  app.post("/api/auth/supabase-session", async (req: Request, res: Response) => {
    if (!ENV.supabaseUrl || !ENV.supabasePublishableKey) {
      res.status(503).json({ error: "Supabase Auth is not configured on the server." });
      return;
    }

    const accessToken = req.body?.accessToken;
    if (typeof accessToken !== "string" || accessToken.length < 20 || accessToken.length > 8192) {
      res.status(400).json({ error: "A valid Supabase access token is required." });
      return;
    }

    try {
      // Ask Supabase Auth to validate the token and return its canonical user.
      // Never trust identity or role claims supplied by the browser.
      const response = await fetch(new URL("/auth/v1/user", ENV.supabaseUrl), {
        headers: {
          apikey: ENV.supabasePublishableKey,
          authorization: `Bearer ${accessToken}`,
        },
        signal: AbortSignal.timeout(8000),
      });
      if (!response.ok) {
        res.status(401).json({ error: "Supabase session is invalid or expired." });
        return;
      }

      const user = await response.json() as SupabaseAuthUser;
      if (typeof user.id !== "string" || !/^[0-9a-f-]{36}$/i.test(user.id)) {
        res.status(401).json({ error: "Supabase did not return a valid user identity." });
        return;
      }

      const openId = `supabase:${user.id}`;
      const name = getDisplayName(user);
      const email = typeof user.email === "string" ? user.email.slice(0, 320) : null;
      await db.upsertUser({ openId, name, email, loginMethod: "supabase-email", lastSignedIn: new Date() });

      const sessionToken = await sdk.createSessionToken(openId, {
        name: name ?? email ?? "QueueSync user",
        expiresInMs: ONE_YEAR_MS,
      });
      res.cookie(COOKIE_NAME, sessionToken, { ...getSessionCookieOptions(req), maxAge: ONE_YEAR_MS });
      res.status(204).end();
    } catch (error) {
      console.error("[Auth] Supabase session exchange failed", error instanceof Error ? error.message : "unknown error");
      res.status(502).json({ error: "Could not verify the Supabase session. Please try again." });
    }
  });
}
