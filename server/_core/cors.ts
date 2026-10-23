import type { Express, NextFunction, Request, Response } from "express";

function parseOrigin(value: string) {
  try {
    const url = new URL(value);
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    return url.origin;
  } catch {
    return null;
  }
}

export function isAllowedWebOrigin(origin: string | undefined, host: string | undefined, configuredOrigins: string[]) {
  if (!origin) return true; // Native clients and same-origin requests without Origin remain supported.
  const normalizedOrigin = parseOrigin(origin);
  if (!normalizedOrigin) return false;
  if (new URL(normalizedOrigin).host.toLowerCase() === host?.toLowerCase()) return true;
  return configuredOrigins.some(configured => parseOrigin(configured) === normalizedOrigin);
}

export function registerApiCors(app: Express) {
  const configuredOrigins = (process.env.SOCKET_ALLOWED_ORIGINS ?? "")
    .split(",")
    .map(value => value.trim())
    .filter(Boolean);

  app.use((req: Request, res: Response, next: NextFunction) => {
    const origin = req.get("Origin");
    if (!isAllowedWebOrigin(origin, req.get("Host"), configuredOrigins)) {
      res.status(403).json({ error: "This website is not allowed to access the QueueSync API." });
      return;
    }

    if (origin) {
      res.vary("Origin");
      res.setHeader("Access-Control-Allow-Origin", origin);
      res.setHeader("Access-Control-Allow-Credentials", "true");
      res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
      res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization");
    }

    if (req.method === "OPTIONS") {
      res.status(204).end();
      return;
    }
    next();
  });
}
