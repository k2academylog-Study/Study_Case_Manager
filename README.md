# Study Case Manager

Study Case Manager connects student and staff records, classroom operations, academic reporting, in-app staff messages, and academic AI workflows for schools and tuition centres. The administrator, staff, and psychologist portals are served by Next.js. **Neon PostgreSQL** persists institutional records, authentication (`auth.users` + HS256 JWT sessions), row-level security (RLS), and private file/report storage (`storage.objects`). A separate FastAPI service runs the GPT-4o mini workflows and hands background analyses to Celery.

## Run the web app

Use Node.js 22.14 or later.

```sh
npm ci
npm run dev
```

Open [the local SCM application](http://localhost:3000/scm/). The [demo workspace](http://localhost:3000/scm/demo/admin/dashboard) opens a fictional institution. Demo edits stay in the current browser. Admin, staff, and psychologist sign-in routes require a configured Neon PostgreSQL database (`DATABASE_URL` and `AUTH_SECRET`).

SCM is independently installable under `/scm/`. With the separate website running on port 3001, use [SCM on the shared website origin](http://127.0.0.1:3001/scm/); `/` and `/admin` remain the public website and its administration. See [PWA installation, privacy and deployment setup](docs/scm-pwa.md).

The public domain is configured through environment variables. See [connect or change a domain](docs/domain-configuration.md) for public/backend origins, HTTPS, Neon Auth trusted domains, email links and SEO configuration. No database or business-logic changes are needed to change the domain.

## Configure an institution on Neon

1. Create a free or paid PostgreSQL project at [Neon](https://console.neon.tech) and copy its connection string (`postgresql://neondb_owner:...@...-pooler.../neondb?sslmode=require`).
2. Generate two 32-byte random secrets:
   - `AUTH_SECRET` (used by both Next.js and FastAPI to sign and verify session JWTs)
   - `INTERNAL_API_SECRET` (shared between Next.js `/scm/api/ai/*` and FastAPI)
3. Copy `.env.example` to `apps/web/.env.local` and `apps/ai-service/.env` and set `DATABASE_URL`, `AUTH_SECRET`, `NEXT_PUBLIC_APP_URL`, `INTERNAL_API_SECRET`, and (for password reset / invite emails) `RESEND_API_KEY` + `EMAIL_FROM`. Keep server credentials out of client bundles and source control.
4. Apply the Neon compatibility schema and all SQL migrations in timestamp order:

```sh
npm run db:migrate
```

5. Create your initial institution and administrator login:

```sh
npm run db:bootstrap-admin
```

6. From `apps/ai-service`, install `requirements.txt` and provision Redis if using AI workflows:

```sh
python -m pip install -r requirements.txt
uvicorn app.main:app --port 8000
```

Run the Celery worker in a separate terminal for academic analyses. On Windows, use `--pool=solo` for the local worker:

```sh
celery -A app.worker:celery worker --loglevel=INFO
```

## Verify

```sh
npm run typecheck
npm test
npm run build
npm run test:e2e
cd apps/ai-service
python -m pytest -q
```

## Deployment

Deploy from the repository root using the two services in [vercel.json](vercel.json). Set `DATABASE_URL`, `AUTH_SECRET`, `NEXT_PUBLIC_APP_URL`, and `INTERNAL_API_SECRET` on Vercel (and `AUTH_SECRET`, `DATABASE_URL`, `INTERNAL_API_SECRET`, and `OPENAI_API_KEY` on FastAPI). [Deployment and operations](docs/deployment.md) covers Neon, the private AI binding, and backups.
