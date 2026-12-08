# K2 Academy website — local development

This is the separate public website application. The existing SCM remains in `apps/web`.

The website forwards `/scm/` to the independent SCM deployment using the required `SCM_ORIGIN` setting. Set `WEBSITE_URL` to the canonical public origin, and set SCM's `NEXT_PUBLIC_APP_URL` to that same public origin. Only SCM is installable; the website and its `/admin` pages have no SCM manifest or service worker. See [domain configuration](../../docs/domain-configuration.md) and [SCM PWA setup](../../docs/scm-pwa.md) for deployment instructions.

From this directory run:

```powershell
$env:NODE_OPTIONS = '--use-system-ca'
npm run db:setup
npm run dev
```

Open http://localhost:3001. `DATABASE_URL` is read from this app's ignored `.env.local`. Never use SCM's database URL. The setup script checks the two endpoints and refuses to run against SCM. The migration creates only the website's `k2_website` schema. Credentials never belong in Git.

Current functionality: institutional homepage, programme directory/details, About, Our Approach, Why K2, Faculty, Results (`/result`, with `/results` redirect), Gallery, Contact, Admissions, responsive navigation, and private Neon enquiry persistence. Each page uses a distinct composition: a four-image home slideshow, a text-first About introduction with photographs below, a programme directory, a learning diagram, a faculty collage, a gallery filmstrip, and a split admissions form. The home slideshow advances every four seconds, with crossfades and no visible slideshow controls; hovering or focusing links does not interrupt rotation; reduced-motion preferences disable autoplay. All four photographs remain editable in the website admin, including existing saved content. The visual system includes image zoom/hover treatments, progressive scroll reveals, entry transitions and a scroll progress indicator with reduced-motion support. Gallery supports category filtering, a modal image viewer, arrow keys, Escape, focus restoration and touch swipes. Faculty has interactive subject focus; verified personal profiles and results await approved academy data. Local Unsplash photographs are identified as samples; provenance is recorded in `public/images/SOURCES.md`.

Enquiry submissions use validation, consent, idempotency, honeypot checks and persisted limits per email. Email delivery is not configured, and enquiry confirmation promises storage only.

## Landing page administration

Open `http://127.0.0.1:3001/admin`. The website admin is independent of SCM. All admin accounts, sessions, landing drafts, published content, revisions, audit records and images live exclusively in the website Neon database under `k2_website`.

Website identity now uses Neon's managed Better Auth on project `orange-glade-70716174`, branch `production`. Create an email/password account at `/auth/sign-up`, sign in at `/auth/sign-in`, and view the current user at `/account`. `GET /api/website/account/me` returns only basic user details and returns 401 when signed out. The managed Auth proxy is `/api/auth/[...path]`; Next's `proxy.ts` protects account routes while public website routes remain public. Signup creates an ordinary user, not an administrator.

To authorize your own website administrator, first create your account and locate its user ID in Neon's Auth user list. An authorized Neon project owner can then run, from this directory:

```powershell
neon neon-auth user set-role YOUR_USER_ID --roles admin
```

Sign in at `/admin/login` with that account's email and password. The server checks the trusted Neon `admin` role and binds the local editor session to the same managed user ID. Successful email/password sign-in opens the dashboard directly. Authenticator enrollment and code verification are no longer required. Admin content, preview and media routes continue to check the managed identity, admin role, active local account and bound local session. Existing sessions previously waiting for authenticator setup can now open the dashboard. Old /admin/security and /admin/verify links redirect to the dashboard for signed-in admins; their old API actions return 410.

The temporary-password bootstrap and legacy password endpoints are retired. Historical `.env.admin-bootstrap` credentials no longer sign in. `npm run admin:create` now prints the managed-account setup instructions and creates no password. SCM's secrets, users, sessions and database remain separate.

`neon init` linked this app and generated `neon.ts`; `neon deploy` enabled Auth and pulled its branch variables into this app's ignored `.env.local`. Keep `NEON_AUTH_BASE_URL` and a private `NEON_AUTH_COOKIE_SECRET` (at least 32 random characters) configured. The Auth URL contains its `/neondb/auth` path. `NEON_AUTH_JWKS_URL` is also pulled by the CLI. No secrets are committed. Local origin `http://127.0.0.1:3001` is registered with managed Auth. Register the exact production origin when deploying the website.

The branch currently has email/password signup enabled and mandatory email verification disabled. Password-reset pages use Neon's email OTP methods, with prior managed sessions revoked on reset. Reset email delivery and code completion have not been exercised against a real inbox. Configure production email delivery and verify that flow before relying on it for account recovery.

The automated plugin installer failed and the skills CLI requires newer Node than the installed 22.16.0. The official `neon` and `neon-auth` skills were installed locally under `.agents/skills` instead; their references are included. Project-local Codex MCP configuration uses OAuth and is pinned to this website project; it contains no API key. The application uses `@neon/auth` 0.8.2 and the existing system Node was not changed.

The website studio is organized by page. Use **Choose a page** to select Home, About us, Why K2, Programmes, each of the six programme detail pages, Our approach, Achievements, Faculty, Results, Gallery, Admissions, Contact, or Header, footer & branding. Each page lists its own content sections with editable headings, paragraphs, captions, image descriptions, image positions and approved image uploads. Search within a section to find specific text. Header and footer edits are shared across the website; top scorers and academy statistics are shared between Home and Achievements. Home retains its section visibility, ordering and list controls. Links remain local website paths; text is rendered as escaped text, never executable HTML.

The **Achievements and top scorers** section also controls the scorer cards on `/achievements`. Edit each examination, student name, score, score description, year, portrait and portrait position. Add, remove or reorder cards, save, preview and publish through the usual workflow. The homepage visibility toggle applies to the home section; the Achievements page always uses the same published scorer content. Initial names, scores and generated portraits are explicitly labelled samples. Change a card's status to **Verified** when replacing it with approved real details, and update its image description and credit. Clearing the portrait uses student initials. Existing eight-section saved documents are upgraded on read without reseeding the database or overwriting edited text.

That section also controls the three academy statistics above the scorer cards on both pages: student count, experienced staff count and years of experience, including their headings and supporting lines. Existing saved documents receive the new fields on read while preserving edited headings and scorer cards. Update these values in website admin, save the draft, preview and publish as usual.

The **Programme highlights** section also controls each homepage card's photographic background, image description, credit and position. Existing cards gain those image fields without overwriting edited text, links or card ordering. Home and programme-directory cards share the photographic blue overlays, red accents, reveal animation, ambient decorative movement and hover/focus transitions. Reduced-motion preferences disable animation and transitions.

1. **Save draft** persists your changes privately. It does not change the published site.
2. **Preview saved draft** opens a protected preview with draft branding and content.
3. **Publish website** makes all saved page and branding changes public together. **Preview this page** opens the selected page with draft text and images; enquiry submission is disabled during private preview. Public content is read dynamically.
4. **Revision history** restores earlier content as a draft. Publishing that draft is a separate action.
5. **Replace draft with published content** discards the current draft after confirmation.

Uploads accept still JPEG, PNG and WebP up to 5 MB, validate decoded content, remove metadata, and resize/re-encode as WebP. Uploaded assets are private until referenced in published landing content; removing the published reference revokes anonymous access. Existing sample images remain labelled. Review credits and descriptions when uploading your own approved photography.

The admin opens with a dashboard at `/admin/dashboard`: real enquiry totals, new enquiries, admission confirmations, programme distribution, daily enquiry trends and recent enquiries. Reporting supports 7, 30 and 90 calendar days in India Standard Time, including honest zero-data and previous-period comparisons. The navy sidebar links to the page editor at `/admin/editor`, enquiries, content pages, media and website access records. Old `/admin/dashboard?page=...` editor links redirect to the new editor route. Enquiries have read-only contact/message details, name search, status filters and pagination. The media library uploads through the existing protected image API, and uploaded images can be reused in the editor. Users & Roles lists existing website access records and links to password settings; it does not change trusted administrator roles. No SCM records or authentication rules are changed. Demonstration scorer cards remain labelled samples and do not represent institutional results.

Verification: `npm test` runs website content validation, admin-role checks, password hashing, authenticator RFC vectors, replay rejection and encryption integrity tests. `npm run build` checks the production build. Live browser checks created a real managed user through signup and read it back through the current-user API; they covered reload restoration, sign-out/sign-in, wrong-password feedback, protected account/API access, ordinary-user admin denial and responsive auth layouts. A separate test temporarily promoted only that generated account, verified direct admin login/private preview/version protection/logout, then restored the account to an ordinary user and removed its local test-only admin mapping. Test credentials and session artifacts live only under the root Git-ignored `.verification` directory and are never logged.

Password-only admin verification also covers both new administrators and accounts with historical authenticator data, direct access from existing pending sessions, inactive-account and ordinary-user denial, retired authenticator endpoints, and logout revocation. Legacy authenticator columns are preserved as historical data but are not used to authorize sign-in.

Page edits are stored as validated page-specific overrides in the existing website content document and revision history. Old saved documents and revisions load with their original text and photos until edited; no database reseeding or schema migration is needed. This uses only the website Neon connection. SCM data, routes, authentication and infrastructure are unchanged.

The page editor opens with **All text & images on this page**. Expand a content group, search across the selected page, or use **Images** to see photographs, backgrounds, image descriptions, credits and positioning together. Header/footer branding is available from every page and is labelled shared. Achievements includes the Home statistics and scorer fields directly. The section selector still provides Home list ordering and visibility controls. About's philosophy-banner background and enquiry success wording are editable. Coverage tests render every public page, verify its text/image controls are registered, and check that saved overrides reach the rendered page.
