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

## Vercel

The public website and website administration are a separate Vercel project from SCM. Set its Root Directory to `apps/website`, enable source files outside the root directory for `packages/deployment`, and use the Next.js settings in `apps/website/vercel.json`. Configure the website-only Neon database and Auth variables from `apps/website/.env.example`; do not copy SCM credentials into that project. Set `WEBSITE_URL` to the website's canonical HTTPS origin and `SCM_ORIGIN` to the existing independent SCM deployment's HTTPS origin. Register the exact website origin with Neon Auth before signing in.

Keep SCM's `NEXT_PUBLIC_APP_URL` set to the public website origin so recovery links and `/scm/` redirects return through the website. The SCM deployment continues to use the repository-root service configuration and its existing database, AI binding and worker settings. Legacy SCM links on that independent deployment redirect to `/scm/` paths; external AI webhook routes retain their existing destinations.

Import the repository as one project. Set the Vercel Root Directory to the repository root. The root [vercel.json](../vercel.json) defines the Next.js web service and the FastAPI AI service. Vercel discovers the FastAPI application in `apps/ai-service/app/main.py`.

Configure these environment variables in Vercel Project Settings:
- `DATABASE_URL` (Neon pooled connection string with `sslmode=require`)
- `AUTH_SECRET` (same 32+ byte secret on web and AI services)
- `NEXT_PUBLIC_APP_URL` (your production HTTPS domain)
- `INTERNAL_API_SECRET` (shared secret between web and FastAPI)
- Optional email: `RESEND_API_KEY`, `EMAIL_FROM`
- Optional AI & worker: `OPENAI_API_KEY`, `OPENAI_BASE_URL`, `OPENAI_MODEL`, `REDIS_URL`, `CELERY_BROKER_URL`, `CELERY_RESULT_BACKEND`

## Data handling and recovery

- Use Neon database branching or point-in-time restore for staging and backups. Since files and generated PDFs live in `storage.objects` in the same Neon database, point-in-time recovery automatically keeps database rows and file attachments consistent.
