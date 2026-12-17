# QueueSync — OpenCode Continuation Handover

Prepared: 2026-12-17 (Asia/Kolkata)
Purpose: preserve repository context for a new coding agent. This document records evidence available in the repository, Git, and this development conversation. It is not a claim that every feature is live or production-verified.

## 1. Repository and release checkpoint

| Item | Verified state |
|---|---|
| Repository | `queuesync` |
| Local path | `D:\Final year Project\queusync\queuesync` |
| Branch | `main` |
| HEAD | `9fd9385dedafaab3f875af6f5715c48262926953` — `Complete QueueSync scheduling, notifications and desktop hardening` |
| Remote | `origin` → `https://github.com/ShauryPatil/queuesync.git` |
| Sync | `main` and `origin/main` matched at inspection; 0 commits ahead and 0 behind |
| Worktree before this file | Application source clean; untracked `.codex-attachments/`, `.codex-remote-attachments/`, and `supabase/.temp/` |
| Changes after checkpoint | No tracked source changes observed. This handover file is newly created and will be untracked until deliberately staged. |

The untracked attachment folders contain developer screenshots. `supabase/.temp/cli-latest` is a local Supabase CLI artifact. Keep both kinds of artifacts out of project commits unless an explicit, reviewed reason arises. The root `.env` exists locally, is ignored by `.gitignore`, and is not tracked. Its contents were not read. Never copy it into the handover or expose its values.

### Deployment evidence

The repository includes `vercel.json` and `docs/setup-checklist.md` describing a Vercel deployment: Vite frontend output in `dist/public`, serverless API entry under `api/`, and Supabase database/realtime integration. The project history also referenced `queuesync-one.vercel.app`. This inspection did not verify the live deployment, deployment logs, configured production variables, active database, or deployed commit. **It is not confirmed that the deployed frontend/backend matches this commit.**

## 2. Project identity and academic context

Project title: **QueueSync — A Real-Time Multi-Vendor Resource Booking and Queue Management System.** The developer describes it as a Computer Engineering diploma capstone for Semester 5. The repository README describes a multi-tenant booking and queue platform for customer web, merchant operations, analytics, and a Windows Electron merchant shell.

No synopsis, academic rubric, or final report was found in the repository or searched attachment/download locations. Comparing current features with the submitted synopsis/report is therefore **pending**. The supplied `Error Logs.pdf` was not found in the repository, attachment folders, Downloads, or Desktop during this handover. Its observations were supplied in the task text and are preserved in §8; screenshots and original PDF layout were not independently inspected.

Expected demonstration described in `docs/setup-checklist.md`: create a merchant and real business, configure resources/services/schedules, publish availability, use a separate customer account to book or join the queue, manage the service lifecycle, and show record-derived analytics. Do not seed fake activity to make the demonstration look populated.

## 3. Architecture and technology

### Application structure

| Area | Implementation found |
|---|---|
| Frontend | React 19 + TypeScript, Vite, Tailwind CSS 4, Radix UI components, Wouter routing, TanStack Query, tRPC React client, Recharts, Framer Motion. Frontend source is under `client/src/`. |
| Backend | Node.js 20+; Express 4 application in `server/_core/app.ts`; tRPC 11 routers and server logic under `server/`; serverless adapter in `serverless-api.ts`, dispatched through `api/`. |
| Persistence | Drizzle ORM. `drizzle/schema.postgres.ts` defines the PostgreSQL `queuesync_runtime` schema. `drizzle/schema.ts` retains the MySQL-compatible schema path. The runtime adapter and deployment choice must be checked against the actual environment before DB work. |
| Authentication | Supabase Auth email/password client in the browser. The client exchanges a validated Supabase access token for a QueueSync HTTP-only session; protected backend procedures use the authenticated QueueSync user. Do not use Supabase service/secret keys in Vite or renderer variables. |
| Authorization | Business membership (`owner`, `manager`, `staff`) is checked server-side for tenant-scoped merchant queries and mutations. Customer bookings/queues/notifications are scoped to the authenticated user. Recheck any new API path in `server/routers.ts`. |
| Realtime | Socket.IO client/server (`/api/socket.io`); Supabase Realtime Broadcast acts as a private cross-instance relay for the documented Vercel setup. Persisted API data remains authoritative; reconnects refetch and resubscribe. Redis is not required by the documented deployment. |
| Notifications | Persisted notifications with read state; backend event notification creation and deduplication by `eventKey`; authenticated realtime delivery; Electron native notifications with account-scoped bounded deduplication and preference settings. Verify database migration presence before rollout. |
| Desktop | Electron merchant shell in `desktop/`; local packaged renderer, loopback API/Socket.IO proxy, restricted preload bridge, `contextIsolation`, sandbox, `webSecurity`, `nodeIntegration: false`, encrypted Windows-protected account-matched cache. Offline view is read-only; offline bookings/queue operations are not supported. |
| Deployment/build | Vercel config, Vite, esbuild. Windows NSIS packaging uses `electron-builder`. Runtime build settings and required environment variables are described in `docs/setup-checklist.md` and `desktop/README.md`. |
| Tests | Vitest tests in `server/`, including route/mocked workflows, helper tests, realtime tests, and UI contract tests. Most are not live-database integration tests. |

### Shared domain model

The primary model is **business → services/categories → resources/professionals → schedules/slots → bookings and queue entries → lifecycle events/service sessions → notifications/analytics**. Presets configure this shared system; they are not separate booking engines. Tenant-owned records carry a `businessId`, and merchant access is checked against business membership. Booking availability is validated on the server in `server/db.ts`, with database transactions/locking and preset-aware allocation. Frontend availability is informational and cannot authorize a booking.

Important files include `shared/businessPresets.ts`, `server/db.ts`, `server/routers.ts`, `server/restaurant-availability.ts`, `server/restaurant-booking.ts`, `server/business-scheduling.ts`, `server/booking-state.ts`, `server/realtime.ts`, `client/src/pages/BusinessDetails.tsx`, `client/src/pages/MerchantWorkspace.tsx`, and `desktop/main.cjs`.

### Commands

| Command | Purpose |
|---|---|
| `npm install` / `npm ci` | Install via npm; `package-lock.json` is committed. README also documents pnpm. |
| `npm run dev` | Start Node development server; expected local URL is `http://localhost:3000/`. |
| `npm run check` | `tsc --noEmit`. |
| `npm test` | Run Vitest suite. |
| `npm run build` | Vite production frontend plus bundled Node server. |
| `npm run build:web` | Vite frontend build for Vercel. |
| `npm run build:serverless` | Bundle serverless API entry. |
| `npm run desktop:dev` | Run dev server and Electron merchant shell. |
| `npm run desktop:build` | Build local renderer/runtime configuration and Windows NSIS package; requires `QUEUESYNC_WEB_URL` and working Electron packaging environment. |
| `npm run db:generate` | Drizzle generation; `drizzle.config.ts` requires `SUPABASE_DB_URL`. Never aim this at production during testing. |

Runtime variables are listed by purpose in `docs/setup-checklist.md`: browser-safe Supabase URL and publishable key; server-only `JWT_SECRET`, Supabase URL/publishable key, database URL/CA material, and Supabase secret/service-role key; optional `SOCKET_ALLOWED_ORIGINS`; desktop build-time `QUEUESYNC_WEB_URL`. Values are deliberately not copied here. Root `.env` is ignored and was not inspected.

## 4. Feature inventory and verification boundaries

Status meanings: **Source** means implementation exists; **Automated** means a test exists and passed in the latest relevant run; **Manual/DB/Production** are separate claims and are marked only when evidence exists.

| Feature | Source and preset behavior | Automated evidence | Manual / real DB / production |
|---|---|---|---|
| `CUSTOM` | Generic services/resources, schedules, bookings and queue; no restaurant/clinic/salon vocabulary required. | Preset/shared booking tests exist. | No comprehensive four-preset browser walkthrough or live database verification recorded. |
| `RESTAURANT` | Dining sections/tables, party size, capacity-aware table allocation, scheduled reservations distinct from walk-in queue, occupancy and restaurant-facing lifecycle. | Restaurant availability, booking and lifecycle-related tests exist and passed in the focused set. | No real PostgreSQL concurrency test or production reservation test verified. |
| `CLINIC` | Administrative appointments through shared booking; professional specialty/eligibility and optional room assignment; no medical-records, diagnosis, prescription, or automated triage scope. | Clinic availability and booking validation tests exist and passed in the focused set. | No live clinic DB, privacy integration, or receptionist role walkthrough verified. |
| `SALON` | Shared service booking with staff/professional eligibility and optional resource allocation; walk-ins use queue. | Salon availability and booking validation tests exist and passed in focused set. | No real DB or end-to-end salon scheduling verification recorded. |
| Business setup | Business create/update and preset configuration; business details/category/status/timezone and settings. | Core and preset unit/workflow coverage exists. | New merchant creation has not been fully re-run against the currently deployed service/database. |
| Services/resources | Service duration/buffer, resources/capacity/status, service-resource associations and resource/professional schedules. | Route and preset tests cover portions. | No live resource creation/query verification recorded. |
| Weekly schedules/availability | Business and resource schedules feed server slot listing and transactional booking validation. | Schedule-window and preset availability tests exist. | No staging/production availability comparison verified. |
| Dated closures/special hours | `businessScheduleExceptions`; full/partial closures, special hours, business timezone and booking limits are present in source. | `business-scheduling.test.ts` (5 tests) and related booking validations passed; these are not live DB migrations tests. | Developer reported this “appears not to work”; no manual/DB reproduction or root cause confirmed. |
| Book/cancel | Server validates business, slot, service/resource, timing/limits, schedule and conflicts; customer can view own bookings and cancel where permitted. | Booking conflict/state/core workflow tests exist. | No live customer account booking/cancellation verification recorded for this checkpoint. |
| Queue/walk-ins | Queue lifecycle waiting → called → in_service → completed, with no-show/cancel; appointment check-in and restaurant/professional walk-ins have preset-aware paths. Queue priority includes actor/time/reason audit fields. | Queue-state, service workflow/completion, priority and realtime tests exist. | No live multi-customer queue or real-time production test verified. Customer notes are only supported where existing intake/notes path allows; document exact use before expanding. |
| Realtime | Authenticated Socket.IO rooms, business-membership checks, broadcast relay and reconnect/refetch behavior. | Realtime tests passed (10 tests in the focused prior run). | No production Vercel multi-instance event run recorded. |
| Notifications | Database notification history/read state, event-key dedupe, user/business scoping, native desktop preference/dedupe. | Notification idempotency and desktop hardening tests passed in focused set. | No real database persistence or Windows notification run verified. |
| Analytics | Server-side aggregation, authenticated business scoping, business-timezone date bounds, booking/queue/utilization metrics; no inferred revenue. | Metric/date helpers passed. A “live records” test exists but has no live DB evidence. | Analytics values against persisted real records are unverified. |
| Merchant workspace | Overview, booking/queue operations, services/resources/schedules/settings, notifications and analytics surfaces. | Component and route tests cover selected behaviors. | Full merchant workflows, empty states, and responsive layouts require human/browser review. |
| Electron merchant app | Packaged local renderer; authenticated API proxy; encrypted account-matched seven-day read-only cache; notification controls; no offline operation queue. | Desktop shell, offline cache and hardening unit tests passed. | Windows NSIS packaging and actual app launch/connectivity remain unverified. |
| Security/tenant isolation | Server-side membership assertions, user-scoped reads, private realtime payloads, restricted Electron preload/IPC and encrypted cache. | Tenant-access/realtime/desktop security tests exist. | Production policy configuration, real tenant isolation and deployed secret configuration not inspected. |

Do not present “test exists” as proof of live PostgreSQL behavior, production deployment, or manual usability. Analytics empty values should remain truthful when there are no records.

## 5. Database and migration status

The PostgreSQL schema is namespaced at `queuesync_runtime`; the baseline Supabase migrations separately set up auth/Data API policies and the private server runtime schema. Tables include users/profiles, businesses/businessMembers, services, resources/resourceServices, resourceSchedules, slots, bookings, queueEntries, serviceSessions, eventLogs, notifications, and dated business schedule exceptions. Relations and indexes are defined in both Drizzle schema files. PostgreSQL is the required target for the Supabase production migration path. The repository also contains a MySQL-compatible schema path; verify which adapter a target environment actually uses before changing schemas.

### Migration sequence

| Filename | Purpose / dependency |
|---|---|
| `0001_queuesync.sql` | Initial Supabase schema/auth-facing tables and policy foundation. |
| `0002_services_and_booking_guards.sql` | Service/resource/slot/booking related schema and guards. |
| `0003_lock_down_rls_auto_enable.sql` | RLS lockdown/enablement for exposed Supabase tables. |
| `0004_queuesync_runtime_postgres.sql` | Private `queuesync_runtime` schema used by the protected PostgreSQL server adapter; preserves existing user/OAuth identity mapping as described in setup docs. |
| `20261017060114_queue_priority_and_service_intake.sql` | Priority/audit and configurable service intake fields. |
| `20261203090000_business_presets.sql` | Adds `businesses.preset`, safe default `CUSTOM`, allowed preset check. |
| `20261203103000_restaurant_booking_fields.sql` | Service buffer, resource dining section and booking party size defaults/constraints. |
| `20261203110000_restaurant_lifecycle_and_occupancy.sql` | Restaurant reservation lifecycle values and separate resource occupancy field. |
| `20261203113000_restaurant_walkin_party_size.sql` | Party size and walk-in compatibility for queue entries. |
| `20261204103000_clinic_appointments.sql` | Professional specialty and booking room reference; queue/service records can represent staff-registered walk-ins without a customer account, with a check requiring either customer or walk-in identity. |
| `20261208100000_business_schedule_exceptions.sql` | Additive dated closure/special-hours table with business FK, active flag, timestamps and time index. |
| `20261210120000_notification_event_idempotency.sql` | Nullable notification `eventKey` plus unique index for event deduplication; existing rows remain compatible with null. |

The timestamp order is consistent. App code that writes notification `eventKey` depends on the last migration; migrate the target database before deploying that app revision. A mismatch can make notification persistence fail after its associated operation has committed. No migration was run against production in this work history. **Applied migration state for both production and staging is unknown.**

No local PostgreSQL executable or `SUPABASE_DB_URL` was available at the latest environment check. Fresh-database setup, migration replay, upgrade safety, and live schema parity have not been verified. Use a disposable local PostgreSQL database for that work; never use production secrets as test credentials.

## 6. Git and release checkpoint

The expected checkpoint was verified against Git: `9fd9385dedafaab3f875af6f5715c48262926953`, message `Complete QueueSync scheduling, notifications and desktop hardening`, branch `main`. It is on `origin/main` with no ahead/behind commits. Before this handover the tracked worktree was clean; untracked artifacts are noted in §1. No commit, push, migration, or database write was performed for this document.

Recommended next checkpoint process: inspect `git status`, `git diff --stat`, full `git diff`, recent history and remotes; categorize source/schema/tests/desktop/docs; scan filenames and changed content for secrets without printing secret values; explicitly exclude `.codex-attachments/`, `.codex-remote-attachments/`, `.env`, `supabase/.temp/`, `dist/`, `release/`, and generated output; stage explicit paths only; review staged diff/stat and `git diff --cached --check`; commit/push only when the developer asks.

## 7. Test history and release gates

### Latest verified local results

On 2026-12-17, at the verified HEAD above:

- `npm test -- --reporter=dot`: **116 passed, 7 failed**, 42 test files; six files failed.
- `npm run check`: **passed** (`tsc --noEmit`).
- `git diff --check`: **passed**.
- The previous focused cross-preset run (same project checkpoint, 2026-12-16): **72 passed across 20 files**.
- Production web/server build (2026-12-16, same source checkpoint): **passed**. Vite warned that a JavaScript chunk exceeded 500 kB; largest was approximately 708 kB. Node also emitted `DEP0205`.
- Current environment: `psql` unavailable, `SUPABASE_DB_URL` unset in process environment, Electron runtime executable absent. These checks did not read `.env`.

These results do not prove concurrent transaction behavior, analytics against live records, fresh migrations, Windows packaging/launch, or deployed production compatibility. The “analytics live record” test passing without a configured live DB is not live-data verification.

### Seven current full-suite failures

All seven reproduced on 2026-12-17. Treat failures as test failures until independently resolved; do not hide them or call them harmless without checking the corresponding UI.

| # | Test | Current failure and interpretation |
|---:|---|---|
| 1 | `server/service-ui-contract.test.ts` | Expects a literal legacy `<Link href="/merchant/services">...` string. Current service navigation is structured differently. Confirm the accessible route/interaction in a browser; update the contract to behavior only if that behavior is correct. |
| 2 | `server/theme-consistency.test.ts` | Expects an old exact CSS selector for light-mode event surfaces. Current stylesheet does not contain that selector. Inspect actual contrast/theme behavior before replacing the assertion. |
| 3 | `server/expressive-surface.test.ts` | Expects a `discovery-console` class absent from the current homepage source. This is a source-string contract mismatch; verify homepage design/structure in browser. |
| 4 | `server/responsive-ui.test.ts` | Expects a previous exact hero font-size utility. Current homepage uses different fluid type values. Verify mobile/tablet widths before revising the expectation. |
| 5 | `server/theme-context.test.tsx` | Test cleanup reads `localStorage.clear()`, but the configured Node Vitest environment has no `localStorage`. Fix test environment/setup, not app theme behavior by assumption. |
| 6 | `server/theme-context.test.tsx` | Test expects accessible name `Color theme`; current control exposes `Color theme: System`. Decide the intended accessible label and make test/component consistent. |
| 7 | `server/home-cta.test.tsx` | Rendering fails with `React is not defined` in Vitest. Production build succeeds; likely JSX test-transform/config gap, but still verify CTA in browser and fix test setup without masking runtime defects. |

Previously supplied dev-server console output (developer-provided, not independently generated in this handover):

```text
(node:15300) [DEP0205] DeprecationWarning: module.register() is deprecated. Use module.registerHooks() instead.
Server running on http://localhost:3000/
[baseline-browser-mapping] The data in this module is over two months old. To ensure accurate Baseline data, please update: npm i baseline-browser-mapping@latest -D
[Auth] Missing session cookie
```

The developer reported the auth line repeats many times. The server starts successfully per that log. Do not blindly update dependencies or suppress the log; determine which requests produce it and whether anonymous access is expected.

## 8. Manual testing backlog — Error Logs observations

`Error Logs.pdf` was unavailable in this environment. The following preserves all 27 observations from the developer’s description. “Not reproduced” means this handover did not run the corresponding manual journey; it is not a claim that the issue persists or is fixed. No root cause is confirmed unless evidence is added later.

| # | Original observation | Relevant area | Current status, investigation/evidence and remaining action | Confirmed root cause / fix |
|---:|---|---|---|
| 1 | Node.js `DEP0205` deprecation warning. | Node runtime/dependencies, Vite/dev server. | Recorded in supplied dev log; server start also reported. Identify dependency calling `module.register()` and check supported Node compatibility before changing versions. | Not confirmed; no fix applied. |
| 2 | `baseline-browser-mapping` data is over two months old. | Frontend build dependency. | Recorded in supplied dev log; freshness warning, not itself an app exception. Check lockfile update path and compatibility; do not run a blind latest update. | Not confirmed; no fix applied. |
| 3 | Repeated `[Auth] Missing session cookie` messages. | Express auth/session middleware, tRPC/API requests, client auth bootstrap. | Reported in supplied log; not traced to request paths. Determine expected anonymous requests vs failed customer/merchant auth and verify both sign-in journeys. | Not confirmed; no fix applied. |
| 4 | Home page product preview feels unnecessary. | `client/src/pages/Home.tsx`. | Product/UX feedback; not re-evaluated in this handover. Ask whether preview serves a demo purpose, then assess removal. | Product decision pending; no fix applied. |
| 5 | “Business not found” error. | `BusinessDetails.tsx`, `businesses.get`, business slug/id and database record. | Reported; no reproduction or cause confirmed. Capture business ID, API response and persisted business state in a safe test environment. | Not confirmed; no fix applied. |
| 6 | Supabase appears to have no entries even though profile was created. | Supabase Auth vs QueueSync `users`/`profiles` and `queuesync_runtime`; DB adapter/config. | Reported; production DB not accessed and `.env` not read. Distinguish Auth account from application profile/business records; verify using a disposable/staging DB. | Not confirmed; no fix applied. |
| 7 | Application loads slowly. | Vite chunks, API bootstrap, auth, network and merchant queries. | No timing profile collected. Measure cold/warm load and API waterfall; note build’s ~708 kB chunk warning. | No cause confirmed; no fix applied. |
| 8 | Live queue UI glitches. | `MerchantWorkspace.tsx`, queue mutations, optimistic updates and realtime. | Queue and optimistic behavior has unit coverage; no current manual reproduction. Test join/call/start/complete with two clients and reconnect. | Not confirmed; no fix applied. |
| 9 | Queue history incomplete and no proper empty state. | Customer queue history API and customer account/history page. | API and history tests exist, but completeness/empty-state claim was not manually verified. Test empty, active and completed history. | Not confirmed; no fix applied. |
| 10 | Top navigation tabs lack active-state indication. | `MerchantSectionNavigation.tsx`, route/view state, customer navigation. | Not rechecked visually. Inspect active semantics, focus state and mobile behavior. | Not confirmed; no fix applied. |
| 11 | Merchant business creation form wastes horizontal space and needs extra scrolling. | Merchant onboarding/business create UI. | Not rechecked at desktop/mobile sizes. Review form layout at target viewport widths. | Not confirmed; no fix applied. |
| 12 | General merchant UI issues. | Merchant workspace and services/settings sections. | Broad report; record exact page, viewport and action during manual testing; do not infer a single cause. | Not confirmed; no fix applied. |
| 13 | Remove “Live connected” everywhere if appropriate, but preserve useful connection/error information. | Network badges/status in customer and merchant navigation. | Product request, not automatically a defect. Audit duplicate success badges; retain actionable offline/reconnecting/error states. | Product decision pending; no fix applied. |
| 14 | Rule saving is slow and lacks a saved confirmation. | Schedule/booking-limit settings mutations and database writes. | Current source includes success/error feedback for schedule/limit mutations, but the reported interaction was not manually retested. Measure save latency and verify feedback corresponds to persistence. | Feedback exists in source; underlying latency cause unconfirmed; no new fix applied here. |
| 15 | Empty live-queue message flickers. | Queue query loading/empty states and realtime invalidation. | Not reproduced. Test initial loading, empty result, join and reconnect; avoid briefly rendering empty before first query resolves. | Not confirmed; no fix applied. |
| 16 | Restaurant dining-resource creation errors. | Resource creation, restaurant fields, API validation/schema migration. | Restaurant tests cover parts; no live DB creation verified. Capture server validation/DB error in disposable DB after schema is current. | Not confirmed; no fix applied. |
| 17 | Operating schedules should support bulk weekday selection. | Merchant schedule editor and schedule API. | Requested usability enhancement; current bulk control status not verified. Confirm day-by-day rules first, then decide implementation. | Feature scope pending; no fix applied. |
| 18 | Operating schedule theme inconsistency. | Schedule controls and semantic light/dark/system tokens. | Theme tests exist but one selector assertion fails. Visually inspect schedule editor in all themes and fix actual contrast/layout defects. | Not confirmed; no fix applied. |
| 19 | Service tab/resource query errors. | Merchant service/resource queries and tenant-scoped API. | No current reproduction or live DB query. Check authorized business ID, service-resource assignments, loading/error UI and deployed schema. | Not confirmed; no fix applied. |
| 20 | Analytics tab errors. | Analytics router/query, date range/timezone, DB aggregation. | Helper tests passed; analytics against persisted records remains unverified. Test with real records in isolated DB and an empty business. | Not confirmed; no fix applied. |
| 21 | Dropdown styling is inconsistent. | Shared Radix Select/Dropdown components and CSS tokens. | Global polish exists, but no visual audit recorded. Inventory native and Radix dropdowns across customer/merchant screens and unify actual inconsistencies. | Not confirmed; no fix applied. |
| 22 | Dated schedule changes appear not to work. | `businessScheduleExceptions`, `scheduleExceptions` router, slot query and booking transaction. | Source and 5 helper tests exist. No manual persistence/availability proof or DB migration verification; test create/deactivate, customer slot filtering and server booking rejection. | No root cause confirmed; no fix applied for reported manual symptom. |
| 23 | Add customer notes during queue. | Queue join/intake fields and merchant queue view. | Existing queue notes/intake fields exist; exact desired note workflow and privacy not verified. Test current path before extending. | Feature details pending; no fix applied. |
| 24 | Consider customer PDF/image attachments. | Customer intake, file storage, access control and privacy. | Feature suggestion only; no implementation assumed. Define retention, private access, size/type limits and consent before building. | Feature decision pending; no fix applied. |
| 25 | Add QR-code scanning to join a queue. | Public business route, QR generation/scanner and queue join API. | Feature suggestion only; no implementation assumed. Define QR target/security and preserve authenticated/server validation. | Feature decision pending; no fix applied. |
| 26 | Verify product against submitted synopsis/report. | Academic requirements and demonstration. | Synopsis/report files unavailable; scope and evaluation compliance remain pending until supplied. | Cannot assess until source documents are provided; no fix applied. |
| 27 | Remove unnecessary sidebar scrollbar. | Merchant layout/sidebar overflow and responsive CSS. | Not rechecked. Inspect whether scrollbar is needed for accessibility/content on short screens before hiding it. | Not confirmed; no fix applied. |

## 9. Recommended continuation roadmap

1. **Logging and environment:** trace missing-cookie request paths, distinguish expected anonymous traffic from session failures, verify Supabase profile/session flow, then investigate Node and Baseline warnings with dependency provenance.
2. **Backend/database reliability:** configure a disposable PostgreSQL DB; verify profile/business persistence, business lookup, service/resource creation and queries, analytics aggregation, schedule exception storage, migration replay and schema parity. Never use production for destructive testing.
3. **Booking and queue reliability:** run full customer and merchant journeys across all four presets, including cancellation, walk-ins, check-in, lifecycle, history, empty states, realtime reconnect and two-client behavior. Use real records only in an isolated DB.
4. **Merchant workspace:** reproduce resource creation/query errors, save latency/confirmation, business form layout, schedule bulk-day needs and queue flicker. Keep error/loading/saved states tied to actual responses.
5. **UI consistency:** verify active navigation, dropdown consistency, theme contrast, connection indicators and sidebar scrolling across mobile/desktop and light/dark/system themes. Treat source-string tests as hints, not substitutes for browser checks.
6. **Customer additions:** decide whether notes already cover the need; consider attachments and QR joining only after the existing flow is stable and privacy/storage/security requirements are defined.
7. **Release validation:** apply migrations only to staging/disposable DB first, run real PostgreSQL concurrency and analytics-record tests, verify production deployment version/schema, package and launch Windows Electron, then complete the academic synopsis/report comparison.

Dependencies: Phases 1–3 require a known test DB and valid test accounts. Phase 4 relies on reliable API persistence. UI cleanup should follow behavioral confirmation so styling does not conceal query or state bugs. Attachment/QR features should wait for authorization and data-retention design. Release sign-off depends on real DB migrations, concurrency, deployed-version confirmation, and Windows package launch.

## 10. Instructions for OpenCode

- Read `CODEX_HANDOVER.md` first, then verify current `git status`, branch, HEAD and remote status yourself.
- Read repository guidance, `README.md`, `docs/architecture.md`, `docs/setup-checklist.md`, environment examples, current migrations and the tests related to the requested area.
- Treat this handover as a map, not authority over current source. Verify every implementation/status claim before changing code.
- Preserve dirty worktree changes and inspect before editing. Never run `git reset --hard`, `git clean`, `git add .`, or `git add -A`.
- Stage explicit paths only. Do not commit/push unless the developer explicitly asks.
- Never apply migrations or alter production records without explicit authorization. Use a disposable PostgreSQL database for destructive/concurrency tests. Never use production credentials in test environments.
- Do not claim real database, production, Windows packaging, or manual journey verification unless it happened and evidence is recorded.
- Work in small phases; inspect the current implementation before each major change. Do not replace real operational records with mock data to make screens look populated.
- Preserve the clinic's administrative-only scope. Do not add medical records, diagnosis, prescriptions, or automated triage.
- Report exact changed files, commands run, results, and remaining limits. Keep secrets out of code, logs, screenshots and handover notes.

## Immediate Next Task

Start with Phase 0: reproduce the repeated `[Auth] Missing session cookie` log in local development, capture only request method/path and whether a cookie is present (never cookie contents), and determine whether the traffic is expected anonymous access or a broken session. Then verify one customer and one merchant sign-in without accessing production data. This should establish whether the reported “profile exists but Supabase has no entries” symptom is an auth identity issue, application database issue, or only a misunderstanding of the separate Auth/profile records before deeper fixes begin.
