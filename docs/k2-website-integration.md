# K2 Academy website integration design

## Subsequent decisions and local implementation

Deployment origins are now environment-only configuration. The domain-independent routing, validated origins, metadata/sitemap generation, HTTPS and authentication callback setup are documented in [domain configuration](domain-configuration.md). Domain names in the historical design below are illustrative and are not application defaults.

The owner has replaced the Supabase requirement below with a **separate Neon project** for the new website. References to Supabase in the original design below are superseded and must not be used as deployment instructions. Website authentication and media architecture will be updated for Neon before those modules are built.

The first runnable public application now lives in `apps/website` and runs independently on port 3001. It includes the homepage, programme directory/details, About, Our Approach, Why K2, Contact and Admissions. Private enquiry persistence uses the separate website Neon database and the versioned `k2_website.enquiries` migration. The setup script refuses the SCM endpoint. Browser checks cover public routes, responsive widths, mobile navigation, real enquiry persistence and cleanup, validation and origin restrictions. Its production build passes.

Website administration is implemented under the website's `/admin` namespace with managed Neon email/password authentication, trusted administrator authorization, opaque database sessions, draft/preview/publication, revisions, audit records and publication-controlled image uploads. Authenticator enrollment was removed at the owner's request. Private credentials and encryption keys remain in Git-ignored files. SCM now runs under `/scm/` with its own manifest, service worker and install controls; the website forwards that prefix to a separate SCM deployment so the two Neon environments stay independent. See [SCM PWA setup](scm-pwa.md) for routing, privacy and deployment details. SCM's database and backend services remain unchanged. The earlier status below records the preimplementation review.

## Status and acceptance gate

Prepared on 7 December 2026 from both supplied master prompts and the existing source.
This document is the required architecture review before application changes.
The full website has not been implemented or deployed.

- Existing SCM baseline commit: `85ee98d`.
- Local backup branch: `backup/scm-before-website-85ee98d`.
- Development branch: `feature/k2-website-integration`.
- Baseline: all 34 existing Vitest unit tests pass.
- Live database connectivity was attempted with read-only `SELECT 1` and could not be verified from this environment.
- PostgreSQL dump tooling is unavailable. A verified Neon backup/restore point remains required.
- Website Supabase project, approved media, contact information and deployment access remain to be supplied.
- No SCM application source, database, credentials, user accounts or production routing has been changed for this integration.

Do not activate production routing or run migrations until the applicable backup, staging and restore gates pass.

## 1. Existing architecture

| Area | Existing implementation | Preservation requirement |
| --- | --- | --- |
| Web | `apps/web`, Next.js App Router, React, TypeScript | Keep the app and its workflows |
| UI | Shared CSS, local Inter/Manrope, Framer Motion, Recharts, Lucide | Keep separate from website styles |
| Records | Neon PostgreSQL, `neon/migrations`, RLS with request identity | Do not apply website migrations here |
| Authentication | PostgreSQL `auth.users`, scrypt passwords, signed HS256 JWTs | Preserve accounts, secrets and verification |
| Sessions | HTTP-only `scm-admin-auth`, `scm-staff-auth` cookies | Distinct from website sessions |
| Documents | Private PostgreSQL `storage.objects`, authenticated API downloads | Preserve private access and download contracts |
| AI | `apps/ai-service`, FastAPI, LangGraph/OpenAI workflows | Preserve model, prompts, providers and contracts |
| Jobs | Celery with Redis broker/result configuration | Keep on worker-capable hosting |
| Messaging | In-app messages, Resend/email and WhatsApp webhook integrations | Preserve delivery and callback routes |
| Deployment | Root `vercel.json` routes web and FastAPI services | Keep original deployment operational |

The first prompt's Supabase requirement applies to the new website. The second prompt's preservation requirement means SCM stays on Neon and its current authentication.

## 2. Existing routes and conflicts

SCM currently owns:

```text
/
/about
/contact
/admin, /admin/login, /admin/set-password, /admin/[...path]
/staff, /staff/login, /staff/set-password, /staff/[...path]
/forgot-password, /reset-password, /auth/confirm
/demo/[role]/[...path]
/api/academic, /api/academic/notifications
/api/admin/psychologists
/api/ai/[...path]
/api/auth/session
/api/files, /api/reports, /api/guidance, /api/psychology
/_next/* and public files such as /mark.svg
/api/v1/webhooks/whatsapp and /api/v1/webhooks/email through the deployment router
```

The website cannot reuse SCM's `/admin` in the same routing tree. A public catch-all must never handle `/scm` requests. DNS cannot route URL paths. Rewriting only the SCM HTML without handling assets, browser fetches, cookies and redirects is insufficient.

## 3. Proposed integration architecture

```text
Primary domain / website deployment
  /                         apps/website public site
  /admin/*                  apps/website website administration
  /api/website/*            website endpoints
  /scm/*                    rewrite to independently deployed SCM staging/production origin

Existing SCM deployment
  apps/web                  existing SCM frontend
  apps/ai-service           existing AI service
  existing workers          Celery + Redis
  existing Neon database    institutional and confidential records

Website Supabase project
  website PostgreSQL        public content, enquiries, roles and audit
  Supabase Auth             website administrator identities
  Supabase Storage          website public/private media
```

Add `apps/website`; do not rename `apps/web`. Use a separate Vercel project with its root directory set to `apps/website`. Do not replace the current root Vercel configuration. Keep existing root npm scripts targeting SCM and add explicit `website:*` scripts.

Both website public pages and its administration belong to one new Next.js application. Each app owns its dependencies, environment, CSS, fonts, logs, migrations, test configuration and rollback.

## 4. Minimum SCM prefix changes

Implement and verify these on staging before switching the domain:

1. Optional build-time SCM `basePath=/scm`; preserve the default unprefixed original deployment until validation succeeds.
2. Audit Next Link/router navigation separately from plain anchors, `fetch`, `window.location`, form actions and downloaded URLs. Next's link prefixing does not automatically fix browser fetch strings.
3. Introduce a small path utility for SCM browser APIs, public assets and response/download URLs. Do not change business request/response payloads.
4. Inspect server redirects, password recovery URLs, invitations, auth confirmation, logout, session renewal, referer portal resolution and origin validation with the prefix.
5. Verify Next asset/image paths, nested refreshes, icons, PDFs and attachments through the gateway.
6. Preserve existing JWT signing/verification and database authorization. Prefer cookie path `/scm` on the prefixed deployment, with original cookie names; retain root scope on the old deployment. Require separate approval if authentication logic rather than path configuration must change.
7. Keep FastAPI contracts and upstream internal binding intact. Preserve public webhook URLs at their existing deployment until provider callbacks have been separately verified.
8. Allow only the configured upstream SCM origin. Never proxy an arbitrary URL supplied by a visitor.

The prefix is a build setting: a new SCM staging build is required. The existing working deployment must remain available throughout the transition.

## 5. Public website and design system

Use the exact palette `#0047AB`, `#00245E`, `#D71920`, `#FFFFFF`, `#F1F5FC`, `#111827`, `#64748B`. Manrope headings and numbers, Inter body. Prefer local font assets. Use editorial compositions, restrained borders and shadows, generous whitespace and visible focus states.

Use only approved institutional photos. Empty photo positions in development are explicitly marked replaceable; production hides unavailable sections. Do not invent teachers, results, founder history, credentials, contact details, opening hours, testimonials or statistics. Draft starter programme copy comes from the supplied brief, with publication reviewed by the academy.

| Route | Desktop composition | Mobile composition |
| --- | --- | --- |
| `/` | Cinematic photographic hero, horizontal verified statistics, editorial story, featured programmes, learning timeline, illustrative monitoring, support, approved showcases | Stacked hero, short copy, natural image ratios, vertical learning journey |
| `/about` | Full-width image hero, alternating story/photos, founder editorial, vision/mission and verified milestones | Single-column story, optional founder, vertical milestones |
| `/programmes` | Cobalt heading, search/filter bar, featured image layout and directory | Stacked filters, full-width programme links |
| `/programmes/[slug]` | Programme hero, content sections, facts rail, programme enquiry | Facts flow into content, selected programme in enquiry |
| `/our-approach` | Seven-stage learning journey with supporting media | Vertical numbered journey |
| `/why-choose-us` | Deep cobalt technology story, synthetic charts, professional support, collaboration diagram | Simplified charts and sequential collaboration explanation |
| `/faculty` | Leadership editorial plus subject/programme filtered portraits | Touch-friendly filters and portrait list |
| `/achievements` | Verified result typography, featured portraits, filters, improvement stories | Readable result blocks, filters and labelled comparisons |
| `/achievements/[slug]` | Approved journey, evidence-backed results, relevant support | Linear readable story |
| `/gallery` | Editorial masonry, category filters, accessible lightbox | Stable image layout, swipe and keyboard navigation |
| `/student-corner` | Announcements, resource directory and upcoming activity | Searchable stacked resources and event list |
| `/announcements/[slug]` | Announcement body, dates, approved attachments | Readable body and full-width download links |
| `/admissions` | Cobalt editorial panel and accessible white enquiry form | Intro followed by single-column form |
| `/contact` | Verified contact details, enquiry and approved map | Direct contact actions and responsive form |
| `/privacy-policy`, `/terms` | Versioned editable policy content | Readable narrow text column |

Navigation uses grouped Programmes and Academics menus. A configurable Study Case Manager link targets `/scm`. The mobile drawer needs focus containment, Escape dismissal, focus restoration, scroll lock and automatic close after navigation.

The homepage intro lasts approximately 2–3 seconds, once per session, with Skip. Reduced-motion users bypass it. Session storage may track the intro only; content and enquiries belong in Supabase. Intro never runs in either administration portal or SCM.

Use Framer Motion already familiar to the repo. Add GSAP only for the explicitly selected intro/mask choreography, with cleanup and reduced-motion alternatives. Illustrative monitoring data remains synthetic and clearly labelled.

## 6. Website database and relationships

Use version-controlled migrations under `apps/website/supabase/migrations`, executed only against the separate website Supabase project. Store no SCM IDs, student case notes, diagnoses or confidential reports in this project.

```mermaid
erDiagram
  profiles ||--o{ user_roles : has
  roles ||--o{ user_roles : assigns
  roles ||--o{ role_permissions : grants
  permissions ||--o{ role_permissions : defines
  pages ||--o{ page_sections : contains
  pages ||--o{ seo_metadata : describes
  pages ||--o{ content_revisions : versions
  programme_categories ||--o{ programmes : groups
  programmes ||--o{ programme_subjects : includes
  subjects ||--o{ programme_subjects : maps
  programmes ||--o{ programme_batches : offers
  programmes ||--o{ programme_faculty : taught_by
  faculty_members ||--o{ programme_faculty : teaches
  programmes ||--o{ programme_faqs : answers
  student_achievements ||--o{ achievement_verifications : verifies
  student_achievements ||--o{ achievement_evidence : supports
  consent_records ||--o{ student_achievements : permits
  media_assets ||--o{ gallery_media : displays
  gallery_albums ||--o{ gallery_media : groups
  programmes ||--o{ enquiries : interests
  enquiries ||--o{ enquiry_notes : records
  enquiries ||--o{ enquiry_status_history : tracks
  enquiries ||--o{ enquiry_assignments : assigns
  enquiries ||--o{ follow_up_tasks : schedules
  profiles ||--o{ audit_logs : performs
```

Remaining entities: website_settings, navigation_items, hero_banners, institutional_statistics, institutional_milestones, leadership_profiles, specialist_profiles, achievement_categories, academic_improvement_stories, testimonials, academic_announcements, academic_resources, resource_categories, academic_events, study_guidance_articles, faqs and notifications.

Use UUID primary keys, foreign keys, timestamps, display order, archive dates, publication states and category/date/search indexes. Use typed section payloads validated with Zod, never executable HTML. Revisions preserve prior content and actor identity; publication and its audit entry are transactional.

Public RLS policies expose only published, unarchived, unexpired records. Personal achievements/media/testimonials also require active consent; achievements require verified status. Private evidence is never selected by public queries. Withdrawal removes public eligibility immediately, including dependent media and cached pages.

Enquiry insertion uses a constrained server endpoint or narrowly granted database function. Anonymous users cannot enumerate enquiries. Use persisted rate limits, honeypot/challenge protection, consent, idempotency and request size limits. Never place service-role credentials in browser bundles.

## 7. Authentication and authorization separation

Website administrators use Supabase Auth and a website-specific cookie namespace. Public signup is disabled. Provision the initial super administrator through documented server-side setup, then invitations. Require MFA for privileged operations and verify the authentication assurance level on the server.

| Role | Scope |
| --- | --- |
| Super Admin | Website configuration, users/roles, publication, enquiries, audits |
| Content Manager | Approved content/media modules; no role administration or enquiry PII by default |
| Admission Counsellor | Assigned or otherwise explicitly authorized enquiries and follow-ups |
| Read-only Administrator | Explicitly authorized read access; no mutation |

Enforce permissions in every endpoint and RLS policy. Do not trust client role values. Use CSRF origin checks for cookie-authenticated writes. Avoid cross-app sign-on and shared logout. Never read SCM cookies to authenticate website administrators.

## 8. Content and operations workflows

- All public modules support create/edit, draft preview, publish/unpublish, archive/restore and accessible reordering.
- Dashboard counts/charts derive from real website records with date and programme filters.
- Achievements have separate draft, verification and consent states. Publication is prevented unless all required states pass.
- Programme pages manage eligibility, objectives, duration, schedule, materials, faculty, FAQs and optional approved fees.
- Enquiries use New, Contacted, Follow-up Required, Interested, Admission Confirmed and Closed. Record assignee, notes, next follow-up, source, consent and status history.
- Restrict exports, log export actions, escape spreadsheet formula prefixes and implement documented retention/deletion.
- Send email through a retryable persisted notification/outbox workflow so email failure does not lose a saved enquiry. Configure recipients and follow-up scheduling.
- Media uses distinct public, draft, private-evidence and approved-resource buckets/policies. Validate actual file signatures and limits. Disallow executable/SVG content. Do not delete media referenced by published content.
- SEO fields, canonical URLs, social metadata, sitemap, robots and structured data derive from published content. Prevent indexing of administration/preview routes.
- Use targeted cache invalidation after publication and consent withdrawal; never cache private enquiries or administrator data publicly.

## 9. Environment and deployment inventory

Preserve SCM environment values. Names observed in the project include:

```text
DATABASE_URL AUTH_SECRET INTERNAL_API_SECRET NEXT_PUBLIC_APP_URL
APP_ENV INSTITUTION_TIMEZONE CONTACT_EMAIL
AI_BACKEND_URL AI_SERVICE_URL OPENAI_API_KEY OPENAI_BASE_URL OPENAI_MODEL
AI_TIMEOUT_SECONDS AI_INPUT_USD_PER_MILLION AI_OUTPUT_USD_PER_MILLION
REDIS_URL CELERY_BROKER_URL CELERY_RESULT_BACKEND
RESEND_API_KEY EMAIL_FROM EMAIL_WEBHOOK_SECRET
WHATSAPP_ACCESS_TOKEN WHATSAPP_PHONE_NUMBER_ID WHATSAPP_BUSINESS_ACCOUNT_ID
WHATSAPP_VERIFY_TOKEN META_APP_SECRET WHATSAPP_GRAPH_API_VERSION
```

No secret values are included in this document. The existing tracked `.env.example` contains credential-shaped values and needs owner review and credential rotation before broader distribution. Changing a template does not revoke credentials already present in Git history.

Website environment template will use its own Supabase URL/publishable key, server-only service key if required for specific operations, website URL, upstream SCM origin and separate notification credentials. It must not inherit SCM `DATABASE_URL` or `AUTH_SECRET`.

Deploy to a preview/staging project first. Test the gateway there. Domain activation requires verified backup, independent Supabase setup, approved institutional content, administrator MFA, notification setup and all applicable regression tests. Do not change DNS/domain assignments until those gates pass.

## 10. Backup and rollback

1. Verify a Neon point-in-time restore window or isolated branch snapshot. Record timestamp and restore identifier securely. Validate restore into a nonproduction branch, including `storage.objects`.
2. Preserve commit `85ee98d` and the original deployment identifiers/configuration. The local Git backup branch is created; it is not a database backup.
3. Back up website Supabase separately, including private/public storage manifests and authentication configuration.
4. On SCM regression, route users to the prior deployment and disable the gateway. Restore its original environment/path configuration. Do not run destructive reverse SQL migrations.
5. Keep original SCM URLs available until migration verification and owner acceptance.

## 11. Implementation and verification roadmap

| Phase | Deliverables | Exit gate |
| --- | --- | --- |
| 0 | Architecture, route/env inventory, Git backup, DB restore verification | Backup and isolated projects verified |
| 1 | Separate app, Supabase schema/RLS, auth/MFA, server authorization, security headers | Database/auth isolation and policy tests |
| 2 | Design tokens, navigation/drawer, footer, intro, CMS-driven home | Responsive/accessibility and no fabricated public facts |
| 3 | About, programmes/details, approach, faculty | Search/filter/details and content workflow checks |
| 4 | Why Choose Us, synthetic monitoring charts, support story | No confidential data and approved claims |
| 5 | Achievements, gallery, student resources, announcements, admissions/contact/legal | Consent gating, gallery and enquiry tests |
| 6 | Full administration, revisions, publishing, media, staff roles | Permission matrix, private media and audit checks |
| 7 | Enquiry assignment/follow-up, notifications, SEO/cache/retention | Transactional persistence and notification retry tests |
| 8 | Prefix adapter/gateway, complete regression, deployment/runbooks | Staging acceptance, rollback drill, owner rollout authorization |

The detailed deliverables in the master prompt remain the acceptance checklist; this document does not substitute for implementation.

Regression covers existing admin/staff/psychologist login, students/staff, classes/batches, attendance, assignments/submissions, assessments/scores, chapters/topics, reports/PDFs, private files, guidance permissions, stress, AI analysis/chat, in-app notifications, configured email/WhatsApp, Celery/Redis and FastAPI. Test nested refreshes and password reset/invitation/session/logout flows under `/scm`.

Cross-app tests must prove independent sessions/logout, zero public access to SCM/enquiry/draft/evidence data, isolated migrations, independent CSS and middleware, and simultaneous tabs. Check 320, 375, 390, 768, 1024, 1440 and 1920 widths, keyboard/focus behavior, reduced motion, file validation, publication invalidation, consent withdrawal and API permissions.

Run TypeScript, applicable unit/integration/E2E suites and both production builds. Report live-service checks separately from synthetic/local tests. Never describe unconfigured integrations as verified.
