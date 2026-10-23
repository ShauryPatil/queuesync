# QueueSync Setup Checklist

QueueSync’s application repository is ready for real operational data. Do not add fabricated businesses, bookings, queues, reviews, metrics, or analytics to demonstrate the product. Create test records through the merchant onboarding, resource, slot, booking, and queue controls.

## Vercel web deployment

The repository root is the correct Vercel **Root Directory**. QueueSync is a root-level full-stack repository whose React/Vite frontend lives in `client/`, while the root `vite.config.ts` owns the frontend build. Do not set Vercel's Root Directory to `client/` or `server/`.

The committed `vercel.json` selects the web-only build and serves the compiled Vite output:

| Setting | Value |
|---|---|
| Install Command | `npm ci` |
| Build Command | `npm run build:web` |
| Output Directory | `dist/public` |
| Root Directory | repository root (`.`) |

Vercel should host only the compiled React frontend. The Node/Express API and Socket.IO gateway require a persistent backend host; deploy them separately and set `VITE_API_BASE_URL` in Vercel to that HTTPS backend origin, without a trailing slash. The frontend then sends tRPC, OAuth callbacks, and Socket.IO traffic to the persistent backend. The SPA rewrite excludes `/api` so backend routes are not swallowed by the frontend fallback.

On the persistent backend, set the server-only `SOCKET_ALLOWED_ORIGINS` variable to the exact browser origin(s) that host QueueSync, comma-separated (for example `https://queuesync-one.vercel.app,https://app.example.com`). This allowlist enables credentialed HTTP API requests and Socket.IO from those sites. Same-origin requests are allowed automatically; cross-origin requests and browser handshakes are rejected unless their exact origin is listed. Do not use `*`.

Required browser-safe Vercel variables are `VITE_API_BASE_URL`, `VITE_SUPABASE_URL`, and `VITE_SUPABASE_PUBLISHABLE_KEY`. The last two configure the email/password sign-in client. `VITE_API_BASE_URL` must point to the separately deployed persistent QueueSync backend; without it, API and session requests go to the static Vercel site and fail. After changing Vercel environment variables, redeploy the frontend because Vite embeds `VITE_` values at build time. Never put database URLs, service-role keys, JWT secrets, or other server credentials in a `VITE_` variable.

## Required configuration before the Supabase production migration

| Value | Where to obtain it | Exposure rule | Purpose |
|---|---|---|---|
| `VITE_SUPABASE_URL` | Supabase project settings | Public | Supabase Auth project endpoint. |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | Supabase API Keys | Public; never use a secret or service-role key here | Browser Supabase Auth client. |
| `SUPABASE_URL` | Supabase project settings | Server | Supabase Auth session verification endpoint (can fall back to `VITE_SUPABASE_URL`). |
| `SUPABASE_PUBLISHABLE_KEY` | Supabase API Keys | Server; publishable key only | Validates Supabase access tokens through Auth. |
| `SUPABASE_SERVICE_ROLE_KEY` | Supabase project settings | **Server only; never commit or expose in the desktop/web renderer** | Administrative migration and secure server automation. |
| `SUPABASE_DB_URL` | Supabase database settings | Server only | PostgreSQL connection for the final database adapter. |
| `QUEUESYNC_WEB_URL` | Your deployed QueueSync URL | Desktop build environment only | The URL loaded by the packaged Electron merchant app. |
| `VITE_API_BASE_URL` | Persistent QueueSync backend URL | Browser-safe URL only | Routes tRPC, OAuth callback, and Socket.IO traffic from the Vercel frontend to the backend. |
| `SOCKET_ALLOWED_ORIGINS` | Exact deployed QueueSync website origin(s) | Server only | Allows the deployed frontend to connect to Socket.IO when frontend and backend use different origins. |

## Supabase production database path

Create a Supabase project and apply migrations `0001_queuesync.sql`, `0002_services_and_booking_guards.sql`, `0003_lock_down_rls_auto_enable.sql`, and `0004_queuesync_runtime_postgres.sql` in order through the Supabase SQL editor or CLI. Migrations 0001–0003 create the Supabase Auth/Data API schema and policies. Migration 0004 creates the private `queuesync_runtime` schema used by QueueSync's server-side PostgreSQL adapter; it preserves the app's existing OAuth users and integer IDs. The runtime schema is intentionally not exposed through the Data API. The server uses its protected database connection and applies tenant authorization in its routes.

Set `SUPABASE_DB_URL` in the ignored root `.env` file using the Session pooler connection string from the Supabase dashboard. Download the project CA certificate from **Settings → Infrastructure → SSL Configuration**, save it as `supabase/prod-ca-2021.crt`, and set `SUPABASE_DB_CA_CERT=./supabase/prod-ca-2021.crt`. QueueSync verifies the database certificate and hostname; do not disable certificate verification. Keep the database password server-side. The desktop and web renderers must never receive this connection string.

## Supabase email sign-in

QueueSync uses Supabase Auth email and password and exchanges a validated Supabase access token for a QueueSync HTTP-only session. The ignored root `.env` contains `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY`; the publishable key is safe for browser use. Never use a `service_role` or secret key in either variable. Hosted Supabase projects require email confirmation by default. To defer verification during development, turn off **Confirm email** in **Authentication → Providers → Email**; QueueSync checks this setting before creating an account and does not submit sign-ups while confirmation is on. Turn confirmation back on before public production use.

The current managed development database remains usable for the product build and contains the matching relational model. When the Supabase credentials are provided, wire the PostgreSQL adapter in place of the development database connection, migrate only legitimate records, and verify tenant-isolation tests against the deployed policy layer.

## Real-time production options

| Approach | Trade-offs | Cost | Setup complexity |
|---|---|---:|---|
| Persistent managed application instance | Keeps the Socket.IO process connected continuously, preserving low-latency tenant rooms and native desktop alerts. This is the direct fit for QueueSync’s live operation model. | Usage-based: up to approximately **$37.50/month** at the full 1 vCPU/0.5 GB 24/7 ceiling, plus metered egress; the included $10 monthly usage credit is applied first. | Low after deployment; switch the app to persistent hosting. |
| Managed real-time provider with a stateless web backend | Reduces the need for a persistent app process but introduces a separate vendor, credentials, and a provider-specific event adapter. | Provider-dependent. | Moderate; replace the Socket.IO transport adapter and configure provider credentials. |

For a modest capstone demonstration, the persistent managed application instance is the most direct implementation route because QueueSync already has a tenant-scoped Socket.IO gateway. For larger multi-region demand, a managed real-time provider is the lighter operational scaling alternative.

## Windows merchant desktop package

Before packaging, set `QUEUESYNC_WEB_URL` to the deployed `/merchant` URL. Run `pnpm desktop:build`; the installer output is written to `release/`. The app loads the same merchant workspace and backend as the web application and invokes native Windows notifications for authenticated queue and booking events.

## Demonstration sequence

Create a merchant account, onboard a real business, add resources and operating hours, publish slots, and then use a separate customer account to create bookings or join the queue. Call, start, and complete services from the merchant workspace. This produces the event timestamps and analytics displayed by QueueSync without relying on seeded business activity.
