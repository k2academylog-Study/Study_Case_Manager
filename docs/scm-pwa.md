# Independently installable Study Case Manager

SCM runs under `/scm/` using the existing application, authentication, role checks and Neon database. The public website and website administration remain separate Next.js applications backed by their separate website Neon project.

## Local URLs

Run the existing SCM server on port 3000 and the website on port 3001:

```powershell
npm run dev
# In another terminal:
cd apps/website
npm run dev
```

Use the website's shared origin for all three entry points:

- Public website: `http://127.0.0.1:3001/`
- Website administration: `http://127.0.0.1:3001/admin`
- Installable SCM: `http://127.0.0.1:3001/scm/`

`/scm` redirects once to `/scm/`, preserving query parameters. The SCM server is also accessible directly at `http://127.0.0.1:3000/scm/`.

## Deployment configuration

Keep SCM and the website in **separate deployments with separate environment variables**. Do not share their `DATABASE_URL` settings. The existing root Vercel configuration, AI service, workers and database schemas are unchanged by this PWA implementation.

1. Deploy `apps/web` with its existing SCM database, authentication and AI environment settings. Next.js compiles SCM with `basePath: "/scm"`; its backend deployment must serve that prefix.
2. Set the website deployment's `SCM_ORIGIN` to the trusted HTTPS origin of that SCM deployment. Supply only the origin, without `/scm`, credentials or query parameters. Rebuild/redeploy the website after changing it. Local execution also reads this setting explicitly from its environment file.
3. Set the website's `WEBSITE_URL` and SCM's existing `NEXT_PUBLIC_APP_URL` to the same canonical public origin. This keeps recovery and invitation links on the public domain under `/scm/auth/confirm`. See [domain configuration](domain-configuration.md) for the DNS, HTTPS and Neon trusted-origin steps for any purchased domain.
4. Attach the public domain to the website deployment. Its Next.js rewrites forward only `/scm/` and its descendants to SCM, including its JavaScript, icons, API calls and server actions. Website routes and APIs continue to use the website deployment.
5. Verify on the deployed HTTPS domain that `/scm/` returns SCM, `/scm/sw.js` has `Service-Worker-Allowed: /scm/`, and `/admin` remains website administration. Also verify existing AI webhook routing independently; the PWA adds no new root-level webhook routes.

No database migrations, dependency installations, account changes or DNS changes are required by the source changes. Production deployment and domain configuration have not been performed locally.

## Installation and launch

Only the SCM layout references `/scm/manifest.webmanifest` and registers `/scm/sw.js` with scope `/scm/`. The worker's HTTP scope header also prevents registration at `/`.

In Chrome or Edge, choose **Install SCM App** inside SCM. A native prompt is used when available; otherwise instructions explain the browser's install menu. On iPhone/iPad, open SCM in Safari and use **Share → Add to Home Screen**. Installation requires HTTPS, except for browser-approved localhost development origins.

The installed application starts at `/scm/`. Unauthenticated users see the existing portal chooser. Existing signed-in administrators, staff and psychologists are routed through the existing role and password-change rules. Standalone mode hides the install control and opens links outside SCM in a browser window. The public website navigation, footer and intro are not part of the SCM layout.

## Privacy and offline behavior

SCM Cache Storage contains only five explicitly approved resources:

- `/scm/offline.html`
- The 192px, 512px and maskable 512px application icons
- The 180px Apple touch icon

The worker never caches dashboards, RSC payloads, authenticated APIs, student images, documents, tokens, attendance, reports or AI results. Private responses have `Cache-Control: private, no-store`; browser API requests also use `cache: "no-store"`. There is no IndexedDB, offline write queue or background synchronization.

When offline, navigation shows a static fallback with this message and a Retry Connection button:

> Study Case Manager requires an internet connection to securely access academic records and AI-powered services.

An already open SCM page hides and makes its content inert while offline, preserving the unsaved form DOM for reconnection. Private records are not restored from the PWA cache. Live write requests reject when the browser reports it is offline. Logout clears only SCM-owned notification/user storage and fictional demo state; it preserves unrelated website storage.

## Updates

The `predev` and `prebuild` scripts derive the worker version from application source and approved assets without reading environment files. Deployments should run the normal `npm run build` command.

A newly downloaded worker waits for explicit **Update Application** confirmation. Updates are disabled while tracked write requests or form submissions are active. Edited forms/dialogs request confirmation before reloading. Other open tabs receive an update notice instead of being forcibly reloaded. Activation removes only outdated `scm-pwa-static-*` caches and preserves all foreign cache names.

## Verification

The implementation was checked using production builds behind the website's local shared-origin rewrite:

- SCM and website production builds and TypeScript compilation.
- 40 SCM unit tests, including domain switching, path/portal resolution, icon sizes, the static cache allowlist and foreign-cache preservation.
- 13 FastAPI/AI workflow tests, including backend health and authorization boundaries.
- Isolated Chrome installation through the DevTools PWA domain, followed by a real standalone app launch at `/scm/`; the temporary test installation was then uninstalled.
- Public website/admin manifest and worker isolation, root-scope registration rejection, offline navigation and retry, failed offline writes, update waiting during an active form, explicit update activation, and cache inspection.
- All 34 existing demo browser workflows pass, covering mobile attendance/chapter selection, submission persistence, reports/PDFs, notification delivery, academic records, psychologist assessments and guidance permissions. Test route URLs now include `/scm/`; older animation/timetable assertions were refreshed to match existing subject-progress, staff-filter, trend-selector and evening-slot controls without changing those application screens.

Successful live account sign-in is reserved for the owner, who elected to verify it personally. Automated authentication checks use the normal login forms with invalid credentials; no authentication bypass or impersonation is used. Physical Android/iOS installation, deployed-domain verification and live external-provider/Celery/Redis processing require their corresponding devices and deployed services.

Useful commands:

```powershell
npm test
npm run build
npm run test:e2e -w @scm/web -- --workers=1
cd apps/ai-service
../../.venv/Scripts/python.exe -m pytest tests -q
```

To run browser tests through the shared local website, set `PLAYWRIGHT_BASE_URL=http://127.0.0.1:3001`. `PLAYWRIGHT_CHROMIUM_PATH` can point to an installed Chrome executable when Playwright's bundled browser is unavailable.
