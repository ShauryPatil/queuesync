# QueueSync Merchant Desktop

The desktop app opens QueueSync's existing merchant web experience in an Electron window. It uses the same authenticated backend and persisted business records; it does not maintain a separate operational database. Booking, queue, resource, service, notification, and analytics behavior remains in the shared web application.

## Development

Run `npm run desktop:dev`. This starts the existing development server and opens its `/merchant` route in Electron. The backend, Supabase configuration, and authentication environment variables must be configured as for the web app.

## Windows installer

Set `QUEUESYNC_WEB_URL` to the deployed merchant route, including `/merchant`, then run `npm run desktop:build`. Example in PowerShell:

```powershell
$env:QUEUESYNC_WEB_URL = "https://your-deployment.example/merchant"
npm run desktop:build
```

The build embeds only this public web URL in an ignored `desktop/runtime-config.json` file. It does not embed Supabase keys, database credentials, or other secrets. The generated NSIS installer is placed under `release/`.

The window keeps context isolation, renderer sandboxing, web security, and Node integration disabled. Only validated notification and retry actions are exposed through the preload bridge. If the remote app cannot be reached, QueueSync shows a retry screen; it does not queue local changes or treat cached state as confirmed.
