# SCM Psychologist Portal — Migration, Security & Deployment Guide

## 1. Migration Execution Order

Apply additive SQL migrations in timestamp order using `npm run db:migrate`:

1. Existing migrations through `neon/migrations/202611290004_fix_assignment_integrity_trigger.sql`
2. Psychologist portal migrations in order:
   - `neon/migrations/202611300001_psychologist_portal.sql`
   - `neon/migrations/202612010001_section_level_permissions.sql`
   - `neon/migrations/202612010002_guidance_share_integrity.sql`
3. Security verification scripts (against a staging/disposable database inside a rolled-back transaction):
   - `neon/tests/academic.sql`
   - `neon/tests/psychology.sql`

## 2. Environment Variables Required

- Web (`apps/web`): `NEXT_PUBLIC_APP_URL`, `DATABASE_URL`, `AUTH_SECRET`, `INTERNAL_API_SECRET`
- AI Service (`apps/ai-service`): `DATABASE_URL`, `AUTH_SECRET`, `INTERNAL_API_SECRET`, `OPENAI_API_KEY`

## 3. Neon & AI Isolation Checks

- Verify `user_roles.role` accepts `'admin'`, `'staff'`, `'psychologist'`.
- Verify `scm_service` (if using the optional restricted AI database role) has **no** permissions on any `psychologist_*`, `psychology_*`, or `student_stress_assessments` tables (`REVOKE ALL` is included in `202611300001_psychologist_portal.sql`).
- Verify `NEXT_PUBLIC_APP_URL` and `RESEND_API_KEY` / `EMAIL_FROM` are configured if sending password recovery emails via `/auth/confirm`.

## 4. Deployment Procedure

1. Run staging database tests, typecheck, unit tests, Python tests, Playwright E2E tests, and Next.js production build.
2. Apply migrations to the target Neon database with `npm run db:migrate` before deploying the web app.
3. Deploy the SCM Worker and then the website Worker using the [Cloudflare runbook](deployment.md#cloudflare-workers). FastAPI runs as a separate service.

## 5. Rollback Procedure

Because `202611300001_psychologist_portal.sql` is strictly additive:

1. Roll back the affected Worker to the prior compatible deployment in Cloudflare.
2. Existing admin, teaching staff, student analytics, and AI agent tables remain untouched and continue functioning without downtime.
3. If an account should temporarily lose psychologist access during rollback, set `account_status = 'inactive'` in `public.psychologist_profiles` and `active = false` in `public.profiles`.
