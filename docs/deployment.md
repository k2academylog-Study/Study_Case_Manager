# Deployment and operations

## Supabase

- Apply migrations in timestamp order using a linked Supabase CLI project and `supabase db push`. Use a separate project for staging. Seed development data only in a development project.
- In Auth, set the HTTPS web origin as the Site URL, allow `/auth/confirm`, disable public and anonymous registration, and configure institutional SMTP. Use [the checked-in email templates](../supabase/templates) for invite and recovery links.
- Create the verified initial administrator in Auth, then run [the administrator bootstrap](../supabase/bootstrap-admin.sql). For staff access, open Staff → Invite staff account, select the staff record and choose Grant staff access. New users receive a setup email. An existing verified sign-in can be connected if it has no institutional membership. Each sign-in belongs to one profile. Deactivating the staff record blocks application and RLS access.
- Preserve private `academic-reports` and `academic-files` storage buckets. Downloads use signed URLs with a 60-second lifetime. Keep `scm_agent` out of the API’s exposed schemas. The notifications table joins the Supabase Realtime publication.
- Use [the AI service role script](../supabase/ai-role.sql) in the SQL editor. Set a strong password through a protected channel. Use a TLS-verified direct or session-pooler `DATABASE_URL` for that role.

[Supabase server-side authentication](https://supabase.com/docs/guides/auth/server-side)

## Vercel

Import the repository as one project. Set the Vercel Root Directory to the repository root. The root [vercel.json](../vercel.json) defines the Next.js web service and the FastAPI AI service. Vercel discovers the FastAPI application in `apps/ai-service/app/main.py`.

The public domain serves Next.js, including the authenticated `/api/ai/*` proxy. FastAPI routes are accessible through the internal service network. The WhatsApp and email callback paths in `vercel.json` route directly to FastAPI to reconcile historical deliveries.

Vercel injects `AI_SERVICE_URL` into the web service at request time. Leave this variable out of the dashboard and environment files. For standalone Next.js and Uvicorn development, `AI_BACKEND_URL` supplies the local backend URL. Run `vercel dev --local` from the repository root to test both services with a generated binding.

Configure the public HTTPS origin in `NEXT_PUBLIC_APP_URL` and the Supabase Auth redirect settings. Provide the Supabase URL and publishable key, the service-role key for web account administration, and a shared `INTERNAL_API_SECRET` for the web proxy and FastAPI. Configure the database, Redis and OpenAI credentials used by FastAPI and the worker for the same deployment environment. Use separate staging credentials for previews.

[Vercel Services](https://vercel.com/docs/services) · [Service bindings](https://vercel.com/docs/services/bindings)

## External Celery worker

Use the Python dependencies or Docker image in `apps/ai-service` on a long-running worker host. From that directory run `celery -A app.worker:celery worker --loglevel=INFO` for background academic analyses. Point the worker and FastAPI at the same persistent Redis broker and database. When upgrading from a version with outbound campaigns, deploy the updated worker and stop the old Celery Beat process or remove the `scm-delivery-tick` Supabase Cron job if you installed it.

## In-app staff messages

Apply [the staff messaging migration](../supabase/migrations/202612010003_in_app_staff_messages.sql) when setting up messages on a Supabase project. In staging, use **Communication** as an administrator to send one message to selected staff and another to all staff. Check the **Notifications** inboxes of a selected and an unselected staff account to verify each audience.

## Data handling and recovery

- Use a separate Supabase project and recipient list for staging. Restrict service credentials to deployment operators. Treat reporting exports as confidential.
- Match institution retention policy to the database and Storage backup plan. Set the retention period in the application and arrange institution-specific removal or anonymization through database operations. Confirm legal holds and record dependencies before deletion. LangGraph checkpoints and external delivery history require their own retention configuration.
- Use Supabase database backups or point-in-time recovery where the institution’s plan provides them. Back up private Storage objects separately and verify their link to report metadata after restoring to a staging project. Run the academic smoke checks and verify roles after a restore.
- Monitor worker lag, out-of-scope access errors, and AI usage. The application records normalized score and attendance evidence. Staff observations and AI recommendations require human academic review.

[Supabase database backups](https://supabase.com/docs/guides/platform/backups)

