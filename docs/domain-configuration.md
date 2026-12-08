# Connect or change the public domain

The public domain is deployment configuration. Changing it does not require database migrations, business-logic changes, new users, or changes to the existing SCM AI service, workers or Redis.

## Routes on every configured domain

| Path | Application |
| --- | --- |
| `/` | K2 Academy public website |
| `/admin` | Website administration using its separate Neon Auth project |
| `/scm` | Permanent redirect to `/scm/`, preserving query parameters |
| `/scm/` | Existing SCM and its independently installable PWA |

Keep the website and SCM in separate deployments. The website forwards only `/scm/` and its descendants to the SCM deployment. Their databases, credentials and authentication remain separate.

Both application builds import the shared `packages/deployment/origin.ts` file from the repository. Keep that directory in the build context. For Vercel projects with an application subdirectory as Root Directory, keep **Include source files outside of the Root Directory in the Build Step** enabled, as described in [Vercel's monorepo guidance](https://vercel.com/docs/monorepos/monorepo-faq).

## Environment settings

Origins contain the scheme, hostname and optional port, without an application path, query, fragment or embedded credentials. Non-local origins must use HTTPS; HTTP is accepted only for localhost/loopback development.

| Setting | Configure in | Value |
| --- | --- | --- |
| `WEBSITE_URL` | Website deployment | The purchased domain's canonical public HTTPS origin |
| `NEXT_PUBLIC_APP_URL` | SCM deployment | The **same public origin** as `WEBSITE_URL`, without `/scm` |
| `SCM_ORIGIN` | Website deployment | The independent SCM backend's HTTPS origin, without `/scm`; never the public website origin |
| `NEON_AUTH_BASE_URL` | Website deployment | The existing managed Neon Auth service URL, including its Auth path |
| `NEON_AUTH_JWKS_URL` | Website deployment | Existing managed Neon Auth JWKS URL |
| `NEON_AUTH_COOKIE_SECRET` | Website deployment | Existing website-only secret; preserve it |
| `EMAIL_FROM` | SCM and applicable backend email configuration | A sender address verified with the configured email provider |

Do not replace `NEON_AUTH_BASE_URL` with the purchased domain. The SDK sends browser requests to the relative `/api/auth` proxy, which communicates with this existing managed service. Changing a website domain does not move the Neon project or its users.

Keep `DATABASE_URL`, `AUTH_SECRET`, `INTERNAL_API_SECRET`, `AI_SERVICE_URL`/`AI_BACKEND_URL`, Redis/Celery settings and all other existing backend credentials unchanged. The two `DATABASE_URL` values must remain independent.

Local shared-origin configuration:

```dotenv
# apps/website/.env.local
WEBSITE_URL=http://127.0.0.1:3001
SCM_ORIGIN=http://127.0.0.1:3000

# apps/web/.env.local
NEXT_PUBLIC_APP_URL=http://127.0.0.1:3001
```

Only those three local origin settings were updated during this change. Existing active credentials were preserved. Example configuration files contain no database or authentication credentials.

## Domain connection sequence

1. Attach the purchased domain to the **website deployment**. Configure the DNS records requested by the hosting provider, wait for a valid TLS certificate, and enable HTTP-to-HTTPS redirection. Choose one canonical origin; redirect aliases such as the apex/`www` variant to it at the hosting layer.
2. Set `WEBSITE_URL` on the website deployment and `NEXT_PUBLIC_APP_URL` on SCM to that canonical HTTPS origin. Set `SCM_ORIGIN` to the separate SCM deployment origin. If only the public domain changes, the backend origin can stay the same.
3. Register the new **exact origin** in the website production branch's Neon Auth trusted-domain list before using login, verification or provider redirects. The origin includes `https://` and has no trailing slash. Use Neon Console → Auth → Domains, or run the following from the already linked `apps/website` project after loading the deployment environment:

   ```powershell
   neon neon-auth domain add $env:WEBSITE_URL
   neon neon-auth domain list
   ```

   Confirm the linked project and branch before changing the allowlist. See [Neon's trusted-domain instructions](https://neon.com/docs/auth/guides/configure-domains).
4. Keep the current managed email/password and email-OTP flows. If enabling an OAuth provider later, use its callback URL from the existing Neon Auth service (`NEON_AUTH_BASE_URL` plus `/callback/` and that provider's identifier). Register the provider callback with the provider, and use a trusted application origin for the later application landing URL. Do not replace or bypass the SDK proxy/middleware.
5. Configure provider-specific sender verification/DNS if changing `EMAIL_FROM`. SCM recovery/invitation links are generated from the configured public origin and `/scm/auth/confirm`; no institution domain is stored in their generation logic.
6. Rebuild and redeploy **both** applications after updating deployment variables. Next.js can embed public variables and rewrites at build time. No source edits or database changes are needed.
7. Verify the checks below before directing users to the new domain. Remove an old Neon trusted origin only after completing the transition. Domain-scoped cookies and installed PWAs do not transfer to another origin: users sign in again and install SCM from the new domain. The underlying records remain in their existing databases.

## URL policy in the source

- Navigation, API calls, file/media paths and static images use relative URLs. Next.js applies SCM's `/scm` base path to its own links and router navigation.
- SCM's manifest ID, start URL, scope and icons remain `/scm/...`; service-worker registration and caches follow the current origin. No purchased domain appears in those assets.
- The shared `packages/deployment/origin.ts` policy validates deployment origins without reflecting credentials in error messages. Missing required origin configuration fails explicitly instead of generating links to a default institution domain.
- Website API/admin origin checks use `WEBSITE_URL`, without trusting arbitrary `Host` or forwarded-host headers. SCM also preserves its existing direct-backend same-origin access alongside the configured public origin.
- Metadata uses the configured `metadataBase`, relative page canonicals and Open Graph URLs. `/sitemap.xml` lists only public website pages on the configured origin. `/robots.txt` excludes administration, account/auth/API and SCM paths; private pages also use `noindex` metadata.
- Third-party API endpoints, standards namespaces and fictional test/demo email addresses are independent of the purchased website domain. They do not determine navigation, cookies, redirects or canonical URLs.

## Verification on the new domain

- Open the homepage and public pages; verify their styles, images, links, enquiry form, canonicals, Open Graph URLs, sitemap and robots response.
- Sign in to `/admin` normally; verify sign-out, session restoration and the existing password-reset flow. Website admin must remain outside SCM service-worker control.
- Open `/scm` and verify a single redirect to `/scm/`, including a request with a query string.
- Sign in using the existing SCM administrator, staff and psychologist accounts. Verify attendance, files, guidance/report permissions, PDFs, notifications and configured AI workflows.
- Install SCM from the new HTTPS origin; launch it and confirm `/scm/`. Inspect caches to confirm only approved static resources, test offline fallback and updates, and confirm `/` and `/admin` have no SCM manifest/controller.
- Confirm external provider/webhook callback URLs at their provider settings if those URLs also move with the domain. Existing internal service bindings and secrets stay unchanged.

Verification passed: both production builds, 40 SCM unit tests, 13 website unit tests, all 34 SCM browser workflows, 13 backend workflow tests and real Chrome installation/standalone launch. Domain-specific browser checks cover canonical/Open Graph URLs on 12 public pages, the 17-entry sitemap, private-route robots rules, origin validation on seven APIs, query-preserving SCM redirects and recovery redirects.

Automated tests exercise two different HTTPS domain/port configurations by changing environment variables only, including email-link generation, manifest resolution, canonical/sitemap URLs and origin checks. A purchased domain was not supplied for this change, so no DNS, TLS certificate or external authentication allowlist was changed. Successful live-account sign-in remains the owner's check, as previously agreed; automated form checks use invalid credentials without changing accounts.
