# SCM Psychologist Portal — Migration, Security & Deployment Guide

## 1. Migration Execution Order

Apply additive SQL migrations in timestamp order (never run destructive `supabase db reset` on staging/production):

1. Existing migrations through `supabase/migrations/202611290004_fix_assignment_integrity_trigger.sql`
2. Psychologist portal migrations in order:
   - `supabase/migrations/202611300001_psychologist_portal.sql`
   - `supabase/migrations/202612010001_section_level_permissions.sql`
   - `supabase/migrations/202612010002_guidance_share_integrity.sql`
3. Security verification scripts (against a staging/disposable database inside a rolled-back transaction):
   - `supabase/tests/academic.sql`
   - `supabase/tests/psychology.sql`

## 2. Environment Variables Required

No new mandatory secrets or environment variables are required beyond the existing SCM configuration:

- Web (`apps/web`): `NEXT_PUBLIC_APP_URL`, `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `INTERNAL_API_SECRET`
- AI Service (`apps/ai-service`): `DATABASE_URL` (`scm_service` role), `INTERNAL_API_SECRET`, `OPENAI_API_KEY`

## 3. Supabase & AI Isolation Checks

- Verify `user_roles.role` accepts `'admin'`, `'staff'`, `'psychologist'`.
- Verify `scm_service` (database role used by FastAPI AI agents) has **no** permissions on any `psychologist_*`, `psychology_*`, or `student_stress_assessments` tables (`REVOKE ALL` is included in `202611300001_psychologist_portal.sql`).
- Verify Supabase Auth site URL includes your deployment origin and `/auth/confirm` redirect for password recovery emails.

## 4. Vercel Deployment Procedure

1. Merge `feat/psychologist-portal` only after completing staging database tests, typecheck, unit tests, Python tests, Playwright E2E tests, and Next.js production build.
2. Apply the pending psychologist portal migrations to the target Supabase project before deploying the web app.
3. Deploy the monorepo via existing root `vercel.json` (Next.js web service + FastAPI AI service).

## 5. Rollback Procedure

Because `202611300001_psychologist_portal.sql` is strictly additive:

1. Revert application deployment on Vercel to the prior commit (`main`).
2. Existing admin, teaching staff, student analytics, and AI agent tables remain untouched and continue functioning without downtime.
3. If an account should temporarily lose psychologist access during rollback, set `account_status = 'inactive'` in `public.psychologist_profiles` and `active = false` in `public.profiles`.
