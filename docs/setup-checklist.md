# QueueSync Setup Checklist

QueueSync’s application repository is ready for real operational data. Do not add fabricated businesses, bookings, queues, reviews, metrics, or analytics to demonstrate the product. Create test records through the merchant onboarding, resource, slot, booking, and queue controls.

## Vercel deployment (frontend and API)

The repository root is the correct Vercel **Root Directory**. QueueSync is a root-level full-stack repository whose React/Vite frontend lives in `client/`, while the root `vite.config.ts` owns the frontend build. Do not set Vercel's Root Directory to `client/` or `server/`.

Vercel serves the compiled Vite frontend and deploys `api/[...path].ts` as the Node.js API and Socket.IO Function. Keep Vercel's Root Directory at the repository root. The function uses the same Express routes and authorization as the local server.

| Setting | Value |
|---|---|
| Install Command | `npm ci` |
| Build Command | `npm run build:web` |
| Output Directory | `dist/public` |
| Root Directory | repository root (`.`) |

The SPA rewrite excludes `/api`, so tRPC, Supabase session exchange, OAuth endpoints, storage requests, and Socket.IO reach the Vercel Function. Leave `VITE_API_BASE_URL` unset so the website uses its own origin. If it is still configured to an old backend host in Vercel, remove that variable and redeploy. WebSocket connections reconnect and re-subscribe when Vercel ends a function invocation; periodic reconnects are expected.

QueueSync uses Supabase Realtime Broadcast as a private server-to-server relay for events between Vercel Function instances; no Redis service is used. Set `SUPABASE_SECRET_KEY` (preferred) or `SUPABASE_SERVICE_ROLE_KEY` as a server-only Vercel variable for this relay and Supabase Auth account deletion. Keep it out of browser and desktop renderer variables. Each function instance still delivers only to its local Socket.IO clients, and merchant recipients are rechecked against business membership before delivery. Supabase Broadcast is transient, so persisted API data remains the source of truth and clients refetch after reconnect. Same-origin browser requests are allowed; set `SOCKET_ALLOWED_ORIGINS` only for additional exact website origins, never `*`. The packaged merchant desktop proxies API and Socket.IO traffic through its loopback-only local server, so it does not need to be added to `SOCKET_ALLOWED_ORIGINS`.

Browser-safe Vercel variables: `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY`. Server-only variables: `JWT_SECRET`, `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_DB_URL`, `SUPABASE_DB_CA_CERT_PEM`, and `SUPABASE_SECRET_KEY` (or `SUPABASE_SERVICE_ROLE_KEY`). `SOCKET_ALLOWED_ORIGINS` is optional for extra origins. Set the Supabase database CA certificate contents (PEM) in `SUPABASE_DB_CA_CERT_PEM`; QueueSync still supports `SUPABASE_DB_CA_CERT` as a local certificate file path. Never put database URLs, service-role/secret keys, JWT secrets, or certificate contents in a `VITE_` variable.

## Required configuration before the Supabase production migration

| Value | Where to obtain it | Exposure rule | Purpose |
|---|---|---|---|
| `VITE_SUPABASE_URL` | Supabase project settings | Public | Supabase Auth project endpoint. |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | Supabase API Keys | Public; never use a secret or service-role key here | Browser Supabase Auth client. |
| `SUPABASE_URL` | Supabase project settings | Server | Supabase Auth session verification endpoint (can fall back to `VITE_SUPABASE_URL`). |
| `SUPABASE_PUBLISHABLE_KEY` | Supabase API Keys | Server; publishable key only | Validates Supabase access tokens through Auth. |
| `SUPABASE_SECRET_KEY` or `SUPABASE_SERVICE_ROLE_KEY` | Supabase project API Keys | **Server only; never commit or expose in the desktop/web renderer** | Authenticates QueueSync's private Realtime Broadcast relay and server-side Supabase Auth account deletion. |
| `SUPABASE_DB_URL` | Supabase database settings | Server only | PostgreSQL connection for the final database adapter. |
| `QUEUESYNC_WEB_URL` | Your deployed QueueSync URL | Desktop build environment only | The URL loaded by the packaged Electron merchant app. |
| `VITE_API_BASE_URL` | Leave unset for same-origin Vercel deployment | Browser-safe URL only | Optional API origin override. Remove any old external backend URL for the all-Vercel setup. |
| `JWT_SECRET` | Generate a long random secret | Server only | Signs QueueSync HTTP-only sessions. |
| `SUPABASE_DB_CA_CERT_PEM` | Contents of Supabase's downloaded database CA certificate | Server only | Verifies Supabase PostgreSQL without a local file in the deployment. |
| `SOCKET_ALLOWED_ORIGINS` | Extra exact website origins, comma-separated | Server only | Only needed for additional cross-origin clients. Same-origin Vercel is allowed automatically. |

## Supabase production database path

Create a Supabase project and apply migrations `0001_queuesync.sql`, `0002_services_and_booking_guards.sql`, `0003_lock_down_rls_auto_enable.sql`, and `0004_queuesync_runtime_postgres.sql` in order through the Supabase SQL editor or CLI. Migrations 0001–0003 create the Supabase Auth/Data API schema and policies. Migration 0004 creates the private `queuesync_runtime` schema used by QueueSync's server-side PostgreSQL adapter; it preserves the app's existing OAuth users and integer IDs. The runtime schema is intentionally not exposed through the Data API. The server uses its protected database connection and applies tenant authorization in its routes.

For Vercel Functions, set `SUPABASE_DB_URL` and the CA certificate PEM in server-only Vercel variables. QueueSync verifies the database certificate and hostname; do not disable certificate verification. Keep the database password server-side. The desktop and web renderers must never receive this connection string. Supabase documents transaction pooling for serverless use, but transaction mode does not support prepared statements; verify compatibility with this app's Drizzle/node-postgres usage before selecting that mode.

## Supabase email sign-in

QueueSync uses Supabase Auth email and password and exchanges a validated Supabase access token for a QueueSync HTTP-only session. The ignored root `.env` contains `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY`; the publishable key is safe for browser use. Never use a `service_role` or secret key in either variable. Hosted Supabase projects require email confirmation by default. To defer verification during development, turn off **Confirm email** in **Authentication → Providers → Email**; QueueSync checks this setting before creating an account and does not submit sign-ups while confirmation is on. Turn confirmation back on before public production use.

The current managed development database remains usable for the product build and contains the matching relational model. When the Supabase credentials are provided, wire the PostgreSQL adapter in place of the development database connection, migrate only legitimate records, and verify tenant-isolation tests against the deployed policy layer.

## Real-time production notes

For this all-Vercel setup, the API Function and Vite frontend deploy from the same Vercel project. Supabase Realtime Broadcast relays safe event envelopes between function instances; no Redis deployment or `REDIS_URL` is needed. Vercel WebSocket connections have a bounded duration, so reconnect/resubscribe is normal. Events are transient notifications; bookings and queue state are still read from persisted records.

## Windows merchant desktop package

Before packaging, set `QUEUESYNC_WEB_URL` to the deployed `/merchant` URL. Run `pnpm desktop:build`; the installer output is written to `release/`. The app serves its packaged merchant renderer locally and uses the same hosted API and database through a loopback proxy. Successful merchant queries are stored as an encrypted, account-matched, seven-day read-only snapshot using Windows-protected Electron storage. Offline operations are not queued. The API remains the only source of truth for bookings, queue order, and availability.

## Demonstration sequence

Create a merchant account, onboard a real business, add resources and operating hours, publish slots, and then use a separate customer account to create bookings or join the queue. Call, start, and complete services from the merchant workspace. This produces the event timestamps and analytics displayed by QueueSync without relying on seeded business activity.
