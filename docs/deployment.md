# Deployment and operations

## Neon PostgreSQL

- Create a project in [Neon Console](https://console.neon.tech) and copy the connection string (`DATABASE_URL`, TLS `sslmode=require`). Use a separate Neon branch or project for staging.
- Apply `neon/01_compat.sql` and all migrations in `neon/migrations/` cleanly using `npm run db:migrate` (this reads `DATABASE_URL` from `apps/web/.env.local` or your environment and records applied files in `public.schema_migrations`).
- Create the initial institution and administrator user using `npm run db:bootstrap-admin`. For staff or psychologist access, open **Staff** -> **Invite staff account** or **Psychologists** -> **Add psychologist**.
- Uploaded attachments (`academic-files`) and generated PDF reports (`academic-reports`) are stored privately in `storage.objects` inside Neon PostgreSQL with RLS enforcement and streamed exclusively through authenticated server endpoints (`/api/files` and `/api/reports`).
- Configure `RESEND_API_KEY` and `EMAIL_FROM` if you want forgot-password recovery and email invites delivered automatically.
- Optional: use [neon/ai-role.sql](../neon/ai-role.sql) if you want a dedicated restricted Postgres role for `apps/ai-service`.

## Authentication & Secrets

- Generate `AUTH_SECRET` and `INTERNAL_API_SECRET` (`node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`).
- Both Next.js (`apps/web/.env.local`) and FastAPI (`apps/ai-service/.env`) must share the exact same `AUTH_SECRET`, `INTERNAL_API_SECRET`, and `DATABASE_URL`.
- Sessions are stored in portal-isolated HTTP-only cookies (`scm-admin-auth` and `scm-staff-auth`) using HS256 JWTs signed with `AUTH_SECRET`.

## Cloudflare Workers

Deploy `study-case-manager-scm` first, then `study-case-manager`, in the same Cloudflare account. The website Worker serves `/` and `/admin`. It forwards `/scm/` and its descendants to the private SCM Worker. `/scm` redirects to `/scm/` with a query-preserving HTTP 308. Cloudflare error `10143` means the website deployment references a Worker Cloudflare cannot find in that account. Check the exact SCM name and its successful first deployment before retrying the website.

### Workers Builds settings

| Setting | SCM Worker | Promotional website Worker |
| --- | --- | --- |
| Dashboard Worker name | `study-case-manager-scm` | `study-case-manager` |
| Root directory | `apps/web` | `apps/website` |
| Build command | `npm --prefix ../.. ci --include=dev && npm run build:cloudflare` | `npm ci --include=dev && npm run build:cloudflare` |
| Deploy command | `npm run deploy:cloudflare:built` | `npm run deploy:cloudflare:built` |
| Build variables | `SKIP_DEPENDENCY_INSTALL=1`, `NEXT_PUBLIC_APP_URL` | `SKIP_DEPENDENCY_INSTALL=1`, `WEBSITE_URL` |
| Service bindings | `WORKER_SELF_REFERENCE` → `study-case-manager-scm` | `WORKER_SELF_REFERENCE` → `study-case-manager`, `SCM_SERVICE` → `study-case-manager-scm` |
| Compatibility | `2026-09-01`, `nodejs_compat`, `global_fetch_strictly_public` | `2026-09-01`, `nodejs_compat`, `global_fetch_strictly_public` |
| Wrangler / OpenNext | [Wrangler](../apps/web/wrangler.jsonc), [OpenNext](../apps/web/open-next.config.ts) | [Wrangler](../apps/website/wrangler.jsonc), [OpenNext](../apps/website/open-next.config.ts) |

Use the same canonical HTTPS origin without `/scm` or any other path for `NEXT_PUBLIC_APP_URL` and `WEBSITE_URL`. Workers Builds uses its default Node.js version. For a local build use a supported Node.js version, at least 22.12. The SCM build uses the root npm workspace lockfile and runs `prebuild` to prepare the PWA. The website uses its own lockfile. The complete checkout supplies `packages/deployment` to both builds. [Workers Builds configuration](https://developers.cloudflare.com/workers/ci-cd/builds/configuration/) · [Build image](https://developers.cloudflare.com/workers/ci-cd/builds/build-image/)

Build release artifacts from a clean checkout with runtime credentials stored separately. OpenNext can include `.env*` file values in its server bundle. Use the build environment for the public origin and use Worker **Settings → Variables and Secrets** for runtime values. Both Wrangler files use `keep_vars` to preserve dashboard-managed variables.

### Runtime variables and secrets

| Worker | Plaintext variables | Secrets |
| --- | --- | --- |
| SCM | `NEXT_PUBLIC_APP_URL`, `AI_SERVICE_URL` for AI and webhook traffic, `EMAIL_FROM` and `CONTACT_EMAIL` where used | SCM's pooled `DATABASE_URL`, existing `AUTH_SECRET`, existing `INTERNAL_API_SECRET`, `RESEND_API_KEY` if sending email |
| Website | `WEBSITE_URL`, `NEON_AUTH_BASE_URL` from the existing website Neon Auth branch | Website's pooled `DATABASE_URL`, `NEON_AUTH_COOKIE_SECRET` (at least 32 characters), existing `WEBSITE_ADMIN_KEY` for legacy authenticator data if used |

Both configurations declare `ASSETS` and `IMAGES`. The website uses its `IMAGES` binding for authenticated admin uploads, including WebP conversion and resizing. [Cloudflare Images binding](https://developers.cloudflare.com/images/optimization/binding/)

Set `AI_SERVICE_URL` to the distinct HTTPS origin of the existing FastAPI service, without a path or credentials. The existing `AI_BACKEND_URL` is also supported. FastAPI and Celery run outside these Next.js Workers using the existing [AI service container](../apps/ai-service/Dockerfile) and runtime settings. Set `APP_ENV=production` on FastAPI. Keep its SCM database connection, `AUTH_SECRET`, `INTERNAL_API_SECRET`, model/provider settings, Redis or Celery broker/backend, and provider signing secrets in that service's environment. If the former deployment supplied FastAPI's URL implicitly, configure its replacement endpoint before enabling AI or callbacks. Existing `/api/v1/webhooks/whatsapp` and `/api/v1/webhooks/email` on the public origin forward through SCM to FastAPI, where provider signature checks run.

### Dashboard sequence

1. Open **Workers & Pages** in the account that contains `study-case-manager`. Create or connect `study-case-manager-scm` there. Enter the SCM build settings and runtime values. Keep **Domains & Routes** empty for SCM. The configuration disables its `workers.dev` and preview URLs.
2. Deploy SCM and confirm a healthy active deployment. For a repository-based first rollout, keep website deployment triggers paused until this succeeds. Leave PR preview deployments disabled for the production pair unless you configure separate staging Workers and services.
3. Open the existing `study-case-manager` Worker. Apply its build and runtime settings and deploy the website. Verify **Bindings** shows `SCM_SERVICE` pointing to `study-case-manager-scm`; the Wrangler file creates this binding during deployment. A successful dry run validates the bundle locally, while Cloudflare checks the named target during deployment.
4. Attach or retain the canonical public hostname on `study-case-manager` under **Settings → Domains & Routes**. Remove any competing route that sends `/scm` to another Worker. Register the exact HTTPS origin with the website's Neon Auth branch. [Cloudflare Custom Domains](https://developers.cloudflare.com/workers/configuration/routing/custom-domains/) · [Neon Auth trusted domains](https://neon.com/docs/auth/guides/configure-domains)
5. Check `/`, `/admin`, `/scm?check=1`, `/scm/staff/login`, `/scm/api/auth/session`, `/scm/sw.js` and `/scm/manifest.webmanifest`. Verify the SCM service-worker scope is `/scm/` and test website and SCM sign-in with existing authorized accounts. Verify existing AI requests and provider callbacks using their configured integration endpoints.

### Local build and dry run

From a clean checkout at the repository root, provide the same origin variables used for the release. Set `WORKERS_CI=1` in the shell to exercise the Workers Builds origin validation before running:

```sh
npm ci --include=dev
npm --prefix apps/website ci --include=dev
npm run build:cloudflare
npm run website:build:cloudflare
npm run dry-run:cloudflare -w @scm/web
npm --prefix apps/website run dry-run:cloudflare
```

For an in-process two-Worker preview, give each Worker its own ignored `.dev.vars` if needed and run `npx wrangler dev -c apps/website/wrangler.jsonc -c apps/web/wrangler.jsonc` from the root. Use development credentials for local auth checks. [Cloudflare multi-Worker development](https://developers.cloudflare.com/workers/local-development/multi-workers/)

### Validation for this migration

| Worker | Next.js production and OpenNext builds | Wrangler dry run |
| --- | --- | --- |
| `study-case-manager-scm` | Passed | Passed at 9,284.14 KiB uncompressed and 2,786.87 KiB gzip |
| `study-case-manager` | Passed | Passed at 10,065.41 KiB uncompressed and 2,113.68 KiB gzip |

Local validation used Next.js 16.4.6 (SCM), Next.js 16.5.0 (website), OpenNext 1.20.20 and Wrangler 4.171.1. The SCM and website suites passed 51 and 44 tests respectively. The FastAPI suite passed 13 tests. The two-Worker preview exercised the `/scm` redirect, staff login, session API, a Next.js Server Action, a cross-origin rejection, and PWA scope and asset delivery. Fixtures covered binary bodies, cookies, webhook signatures, and image processing. The website media route returned HTTP 401 for a signed-out request and 403 for an invalid origin.

The builds ran with the installed dependencies in an isolated source copy. Fresh installs could not finish locally because npm cache entries were missing and the sandbox blocked access to the npm registry. Local verification used no production credentials. The website homepage and admin layout require their configured Neon database. Live sign-in, live provider and Redis/Celery traffic, the public domain, and account-side binding resolution are rollout checks. OpenNext reported its Windows and experimental Node.js Proxy warnings. Wrangler reported a duplicate key in the generated SCM bundle.

### Files changed

- SCM deployment and PWA headers in `apps/web/wrangler.jsonc`, `apps/web/worker.mjs`, `apps/web/next.config.ts`, `apps/web/package.json`, and `apps/web/lib/pwa-headers.ts`.
- Website deployment and routing in `apps/website/wrangler.jsonc`, `apps/website/worker.mjs`, `apps/website/next.config.ts`, `apps/website/package.json`, and `apps/website/proxy.ts`. Exact webhook paths live in `packages/deployment/ai-webhooks.mjs`.
- Website media processing in `apps/website/app/api/website/admin/media/route.ts` and `apps/website/lib/media-upload.ts`. SCM report build repair in `apps/web/components/reports.tsx`.
- Removed `vercel.json` and `apps/website/vercel.json`. Updated `.gitignore`, both `.env.example` files, both `README.md` files, and the deployment, domain, website integration, psychologist portal, and PWA guides in `docs/`.

## Data handling and recovery

- Use Neon database branching or point-in-time restore for staging and backups. Since files and generated PDFs live in `storage.objects` in the same Neon database, point-in-time recovery automatically keeps database rows and file attachments consistent.
