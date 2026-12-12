# QueueSync Merchant Desktop

The Electron app packages the merchant renderer locally and connects to the same authenticated QueueSync API and database as the website. It does not maintain a separate operational database. When online, it encrypts a recent, account-matched snapshot of successful merchant queries using Windows-protected Electron storage. Offline, the merchant workspace can open from the packaged files and display that snapshot as read-only. Queue, booking, resource, service, and settings changes are never queued or reported as saved while disconnected. Customer web pages do not use this offline cache.

## Development

Run `npm run desktop:dev`. This starts the existing development server and opens its `/merchant` route in Electron. Development mode requires a working local server and network; offline behavior is for packaged builds.

## Windows installer

Set `QUEUESYNC_WEB_URL` to the deployed merchant route, including `/merchant`, then run `npm run desktop:build`:

```powershell
$env:QUEUESYNC_WEB_URL = "https://your-deployment.example/merchant"
npm run desktop:build
```

The build packages the Vite renderer and stores the public API origin in an ignored `desktop/runtime-config.json`. It does not embed database credentials, Supabase secret keys, or other server secrets. The NSIS installer is placed under `release/`.

The packaged app forwards API and Socket.IO traffic through its loopback-only local server, so the browser session remains same-origin and Vercel does not need a new CORS origin. The app still calls the hosted API; offline mode only displays previously cached merchant data. Supabase public auth settings are compiled from the local Vite environment at build time. Never add a Supabase secret or service-role key to the desktop build.

The encrypted cache is tied to the signed-in Supabase account and current Windows user, expires after seven days, and is removed when the user signs out. If Windows secure storage is unavailable, the app skips saving snapshots. The packaged app listens only on `127.0.0.1:41739` to serve its local renderer.

The window keeps context isolation, renderer sandboxing, and web security enabled, with Node integration disabled. The preload bridge exposes validated notification, retry, and encrypted-cache operations only to the trusted local renderer. Cached information is never treated as current availability or as a confirmed operation.

The merchant app icon is maintained in `desktop/assets/queuesync-icon.svg` and exported as PNG for the app window and multi-size ICO for the Windows executable and NSIS installer.
