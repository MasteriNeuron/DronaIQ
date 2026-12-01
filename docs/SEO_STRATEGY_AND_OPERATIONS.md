# DronaIQ Technical SEO, IndexNow & India-First Search Strategy

Canonical Platform Origin: `https://dronaiq.in`  
Verification Scope: Repository-verified behavior (`lib/seo/*`, `app/*`, `proxy.ts`, `next.config.ts`) and local Vitest/production smoke checks. Any search-volume, CPC, ranking-difficulty, or field Core Web Vitals metrics requiring live Google Search Console, Google Keyword Planner, Bing Webmaster Tools, or live CrUX telemetry are explicitly marked **Not verified**.

---

## 1. Canonical Origin, Crawlability & Parameter Hygiene

### 1.1 Single Canonical Policy
- **Canonical origin:** `https://dronaiq.in` enforced centrally in [`lib/seo/platform.ts`](../lib/seo/platform.ts) (`SITE_URL` / `canonicalUrl()`), inherited by root `metadataBase` ([`app/layout.tsx`](../app/layout.tsx)), [`app/(marketing)/layout.tsx`](../app/(marketing)/layout.tsx), [`app/sitemap.ts`](../app/sitemap.ts), [`app/robots.ts`](../app/robots.ts), JSON-LD graphs ([`lib/seo/schema.ts`](../lib/seo/schema.ts)), and IndexNow ([`lib/seo/indexnow.ts`](../lib/seo/indexnow.ts)).
- **Production environment guard:** In `NODE_ENV === "production"`, `resolveCanonicalSiteUrl()` rejects malformed URLs, embedded credentials, non-HTTPS (`http://`) origins, `www.` origins, `localhost`/`127.0.0.1`/RFC1918 hosts, paths, query strings, hashes, custom ports, and any host other than `dronaiq.in`.
- **Trailing-slash & protocol/host consolidation:**
  - `next.config.ts` keeps `trailingSlash: false`; Next.js redirects subpath trailing slashes (`/pricing/` -> `/pricing`). Root `/` resolves consistently to `https://dronaiq.in` in both `<link rel="canonical">` and `sitemap.xml`.
  - [`proxy.ts`](../proxy.ts) issues `308` permanent redirects from `www.dronaiq.in` and plain HTTP (`x-forwarded-proto: http`) requests to `https://dronaiq.in` without relying on untrusted `Host` headers.
  - Uppercase variants of registered marketing/demo/auth routes (e.g. `/Pricing`, `/Platform/Fee-Management`) `308`-redirect to lowercase canonical paths while preserving functional query params.
- **Tenant school isolation:** Individual school sites (`<slug>.dronaiq.in` or verified custom domains) retain their own `canonicalOrigin()`, `robots.txt`, `sitemap.xml`, and `School` / `EducationalOrganization` JSON-LD under `app/sites/[tenantSlug]/*`. Platform OG images live only on `app/(marketing)/*` and never leak onto school domains.

### 1.2 Query Parameter & Duplicate Control
| URL / Parameter Pattern | Functional Behavior | SEO Policy |
|---|---|---|
| `/demo`, `/demo?theme=royal-oxford`, `/demo?theme=...` | Interactive theme switching works functionally (`searchParams.theme`) | `noindex, follow` + `X-Robots-Tag: noindex, follow` + clean self-canonical `https://dronaiq.in/demo`; excluded from `sitemap.xml` |
| `/demo/mandatory-public-disclosure?theme=...` | Theme preview on sample Appendix IX disclosure | `noindex, follow` + `X-Robots-Tag: noindex, follow` + clean canonical `https://dronaiq.in/demo/mandatory-public-disclosure` |
| `/demo/school` | Aurora sample school preview | `noindex, follow` + clean canonical `https://dronaiq.in/demo/school`; excluded from `sitemap.xml` |
| `/pricing?utm_source=...` (or any marketing query params) | Preserved in browser for campaign attribution | Canonical remains clean `https://dronaiq.in/pricing`; tracking URLs never enter `sitemap.xml` |
| `/login?next=...&error=...`, `/signup` | Functional redirect/error handling | `noindex, nofollow` + `X-Robots-Tag: noindex, nofollow` + clean self-canonical |
| `<slug>.dronaiq.in/?lang=hi`, `?category=...` | Preserved for bilingual school sites & notice filtering | Tenant metadata canonicalizes cleanly to `site.origin + path` |

### 1.3 Separating Access Control, Indexing Control & Crawl Control
- **Access Control (Security):** `/portal/*`, `/dashboard/*` (`/admin/*`), `/hq/*`, `/onboarding`, and private `/api/*` endpoints enforce server-side authentication and RBAC/tenant isolation (and `/hq/*` returns `404` to non-platform-admins). Robots rules are never relied upon for security.
- **Indexing Control (`noindex`):** Non-public, sandbox, auth, and isolated routes (`/colleges`, `/demo*`, `/login`, `/signup`, `/forgot-password`, `/reset-password`, `/onboarding`, `/portal/*`, `/dashboard/*`, `/admin/*`, `/hq/*`) emit `<meta name="robots" content="noindex, ...">` and/or HTTP `X-Robots-Tag` headers.
- **Crawl Control (`robots.txt`):** [`app/robots.ts`](../app/robots.ts) disallows non-HTML endpoints (`/api/`, `/auth/`) only. Pages carrying `noindex` (`/colleges`, `/demo*`, `/login`, `/signup`) are deliberately **not** disallowed in `robots.txt` so crawlers can read their `noindex` directives and avoid retaining stale indexed stubs.

---

## 2. Explicit Route Policy Inventory (`lib/seo/registry.ts`)

| Route Pattern | Public | Indexable | In Sitemap | Robots Directive | Canonical | Policy Reason |
|---|---|---|---|---|---|---|
| `/` | Yes | Yes | Yes | `index, follow` | Self (`https://dronaiq.in`) | Flagship DronaIQ landing page |
| `/platform` | Yes | Yes | Yes | `index, follow` | Self (`/platform`) | Full 29-module directory |
| `/platform/[slug]` (29 routes) | Yes | Yes | Yes | `index, follow` | Self | Honest module capability & status pages |
| `/solutions/[slug]` (7 routes) | Yes | Yes | Yes | `index, follow` | Self | Audience-specific decision-maker pages |
| `/integrations` | Yes | Yes | Yes | `index, follow` | Self | Add-on & integration directory |
| `/integrations/[slug]` (7 routes) | Yes | Yes | Yes | `index, follow` | Self | Integration capabilities & fee transparency |
| `/websites/[slug]` (4 routes) | Yes | Yes | Yes | `index, follow` | Self | Aurora websites, 5 themes, Appendix IX CMS |
| `/philosophy/[slug]` (3 routes) | Yes | Yes | Yes | `index, follow` | Self | Heritage & design philosophy |
| `/resources/product-tour` | Yes | Yes | Yes | `index, follow` | Self | Flagship interactive OS walkthrough |
| `/resources/[slug]` (5 additional routes) | Yes | Yes | Yes | `index, follow` | Self | Guides, CBSE & DPDP docs, FAQs, Help |
| `/company/[slug]` (6 routes) | Yes | Yes | Yes | `index, follow` | Self | About, approach, security, partners, contact |
| `/pricing` | Yes | Yes | Yes | `index, follow` | Self (`/pricing`) | Live billing catalogue or honest trial CTA |
| `/dpdp-readiness-check` | Yes | Yes | Yes | `index, follow` | Self | Bilingual DPDP & CBSE self-assessment |
| `/colleges` | Yes | No | No | `noindex, nofollow` | Self (clean) | Isolated non-K12 placeholder |
| `/demo`, `/demo/school`, `/demo/mandatory-public-disclosure` | Yes | No | No | `noindex, follow` | Self (clean) | Sample-data interactive sandboxes |
| `/login`, `/signup`, `/forgot-password`, `/reset-password` | Public entry | No | No | `noindex, nofollow` | Self (clean) | Auth entry forms & query states |
| `/onboarding` | Authenticated | No | No | `noindex, nofollow` + `X-Robots-Tag` | None | Logged-in tenant onboarding wizard |
| `/portal/*`, `/dashboard/*`, `/admin/*`, `/hq/*` | Authenticated | No | No | `noindex, nofollow` + `X-Robots-Tag` | None | Authenticated school & HQ apps |
| `/api/*`, `/auth/*` | Endpoint | No | No | Disallowed + `X-Robots-Tag` | None | Non-HTML APIs & OAuth/PKCE callbacks |
| `/sites/*` | Internal | No | No | Blocked (`/__unknown_host`) | Per-tenant host | External access rewritten to 404 |

Total indexable canonical platform URLs in `sitemap.xml`: **67**.

---

## 3. Structured Data Rules (`lib/seo/schema.ts`)

- Emitted via [`components/seo/JsonLdScript.tsx`](../components/seo/JsonLdScript.tsx) using `<script type="application/ld+json">` and XSS escaping (`jsonLdString`).
- **`Organization`** (`@id: https://dronaiq.in/#organization`) + **`WebSite`** (`@id: https://dronaiq.in/#website`): DronaIQ is a K-12 software platform, so it is typed strictly as `Organization` (never `School` or `EducationalOrganization`). No unverified office address, founding date, awards, reviews, or `AggregateRating` fields are emitted.
- **`SoftwareApplication`**: Emitted on `/`, `/platform`, `/resources/product-tour`, and `/platform/[slug]` **only** when the module status is `available` or `addon` (never on `in_development` or `planned` pages). No invented `offers` prices or fake user ratings.
- **`BreadcrumbList`**: Emitted only matching visible `<nav aria-label="Breadcrumb">` items rendered on the page.
- **`FAQPage`**: Emitted on `/platform/[slug]` and `/resources/faqs` strictly mirroring visible `<FaqList>` items.

---

## 4. India-First Evidence-Based Keyword Strategy

Search volumes, difficulty scores, CPC, and CTR below are **Not verified** (this offline repository environment has no live access to Google Search Console, Google Keyword Planner, Bing Webmaster Tools, or live Google.co.in SERPs). Target selection and audience mapping below reflect verified product capabilities shipped in the repository.

### 4.1 Keyword Cluster Matrix

| Cluster & Primary Keyword | Secondary Variations | Intent / Funnel | Decision-Maker | Target Route | Format | Competitor SERP Observation / Content Gap | Internal Links | Conversion Action | Status |
|---|---|---|---|---|---|---|---|---|---|
| **school ERP software India** | Indian K-12 school management software, AI school operating system India | Commercial / MOFU | School Owner, Trustee, Principal | `/` & `/platform` | Landing + categorised module directory | Competitors stack buzzwords cleanly or hide real pricing/feature availability; DronaIQ separates live vs planned modules transparently | `/platform/*`, `/solutions/*`, `/resources/product-tour`, `/pricing` | Book Demo / Start 14-day Trial | **Existing (Verified live)** |
| **CBSE school ERP software** | CBSE report card software, CBSE affiliation school management | Commercial / MOFU | Principal, Academic Coordinator | `/platform/report-cards` & `/platform/cbse-disclosure` | Module breakdown + workflow + FAQs | Many ERPs treat Appendix IX and A4 report cards as disconnected tools; DronaIQ links published marks, TC verification & disclosure reminders | `/websites/cbse-disclosure-websites`, `/resources/cbse-disclosure-guide` | Product Tour / Trial | **Existing (Verified live)** |
| **school admission management system** | school enquiry CRM India, online admission form school website | Commercial / BOFU | Admissions Desk, Admin Staff | `/platform/admission-management` | Feature & workflow page | Gap in connecting public Aurora/theme inquiry forms straight to 1-click enrolment and sibling/parent records | `/websites/school-website-builder`, `/platform/student-management` | Start Trial / Explore Demo | **Existing (Verified live)** |
| **school fee management software** | UPI school fee collection, ClearPay parent fee portal, Indian school receipt software | Commercial / BOFU | Accounts Team, Principal | `/platform/fee-management` | Solution & workflow overview | Parents complain about opaque dues; DronaIQ ClearPay breaks down concessions, fines, oldest-due-first settlement & A4 receipts | `/platform/accounting`, `/integrations/payment-gateways`, `/solutions/accounts-teams` | Book Demo / Sign In | **Existing (Verified live)** |
| **school accounting and fee reconciliation software** | school double entry accounting TallyPrime XML export | Commercial / BOFU | School Accountant, Auditor, Trust CFO | `/platform/accounting` & `/integrations/tallyprime` | Accounting + integration disclosure | Generic school ERPs lack maker-checker vouchers and Tally XML exports; requires transparent vendor fee disclosure | `/platform/fee-management`, `/platform/budgets-and-procurement` | Book Walkthrough | **Existing (`addon`)** |
| **school HR and payroll software** | school PF ESI salary software India, A4 payslip generator | Commercial / MOFU | HR / Accounts, Principal | `/platform/hr-and-payroll` | Module + compliance workflow | Needs honest Indian statutory payroll framing (PF/ESI/PT runs, approval lock) paired with staff leave & substitution | `/platform/timetable-and-substitutions`, `/solutions/administrators` | Start Trial | **Existing (Verified live)** |
| **parent teacher communication app** / **school mobile app for parents** | parent portal for school fees attendance report card | Informational & Commercial / TOFU-MOFU | Parents, Teachers, Principal | `/platform/role-portals` & `/solutions/parents` | Dedicated role portal guide | DronaIQ serves web-based responsive Parent & Teacher Portals (do **not** market native iOS/Android app stores until built) | `/platform/homework-and-academic-intel`, `/platform/whatsapp-parent-hub` | Explore Product Tour | **Existing (Web portals live; native store app not available)** |
| **school homework management software** | teacher homework tracker Indian schools, learning gaps | Commercial / MOFU | Teachers, Academic Heads, Parents | `/platform/homework-and-academic-intel` | Classroom & parent workflow page | Highlights mandatory teacher approval gate before insights or grades reach families | `/platform/assessment-management`, `/solutions/teachers` | Explore Platform | **Existing (Verified live)** |
| **AI school assistant** / **AI school management software** | bilingual Hindi English school AI Q&A, campus early warning AI | Differentiated Commercial / TOFU-MOFU | Principal, Trustee, Parents | `/platform/school-ai-companion`, `/platform/institutional-ai`, `/platform/ops-intelligence` | Architecture + guardrail pages | Competitors often pitch unconstrained ChatGPT wrappers; DronaIQ grounds Q&A in school-scoped records, PII stripping & honest missing-data rules | `/resources/dpdp-privacy-guide`, `/solutions/principals` | Product Tour / Trial | **Existing (Verified live)** |
| **CBSE mandatory public disclosure website** | Appendix IX disclosure checklist school website India | Informational / TOFU | Principal, CBSE Coordinator | `/websites/cbse-disclosure-websites` & `/resources/cbse-disclosure-guide` | Practical guide + demo disclosure | Static PDF uploads expire unnoticed; DronaIQ pairs 60/30/7-day expiry reminders with public Appendix IX hosting | `/dpdp-readiness-check`, `/demo/mandatory-public-disclosure` | Run Readiness Check | **Existing (Verified live)** |
| **DPDP act readiness schools India** | child photo consent school software India May 2027 | Informational / TOFU | Principal, Trust Management, IT/DPO | `/dpdp-readiness-check` & `/resources/dpdp-privacy-guide` | Interactive 2-minute tool + guide | Captures high-intent leadership traffic ahead of May 2027 enforcement while distinguishing self-assessment from legal advice | `/company/security`, `/platform/role-portals` | Complete Check / Contact | **Existing (Verified live)** |
| **multi-branch school management software** | school group ERP software trust campuses | Commercial / MOFU | School Trusts, Group Directors | `/solutions/school-trusts` & `/platform/multi-campus` | Role overview + roadmap status page | Must clearly state multi-campus consolidated governance is **Planned** (`multi-campus` has `status: "planned"`); per-school workspaces run today | `/company/our-approach`, `/platform` | Contact Sales | **Partially live (Trust governance via per-school isolation live; cross-branch consolidation planned)** |
| **school transport management software** | school bus compliance GPS boarding alerts | Commercial / TOFU-MOFU | Transport Coordinator, Parent, Principal | `/platform/transport-management` & `/integrations/gps-tracking` | Transparent live vs upcoming breakdown | Vehicle compliance/fitness expiry & GPS feed diagnostics work today; live route stops/boarding events are marked **In development / Planned** | `/platform/ops-intelligence`, `/integrations` | Explore Platform | **Partially live (Compliance & GPS diagnostics live; live boarding upcoming)** |
| **TRAI DLT SMS & WhatsApp school broadcasts** | school circular WhatsApp Business DLT templates | Commercial / MOFU | Admin Staff, Comms Coordinator | `/integrations/whatsapp-business` & `/integrations/sms-dlr-dlt` | Integration & compliance disclosure | Clarifies WhatsApp Business add-on works today with school's Meta WABA; bulk TRAI DLT SMS gateway dispatch is labelled **In development** | `/platform/whatsapp-parent-hub`, `/platform/announcements-circulars` | Contact / Explore | **Partially live (WhatsApp add-on & circulars live; bulk DLT SMS in development)** |

### 4.2 Search-Intent Separation & Truth Boundaries
- Each decision-maker maps to distinct intent pages (`/solutions/principals`, `/solutions/administrators`, `/solutions/teachers`, `/solutions/accounts-teams`, `/solutions/parents`, `/solutions/students`, `/solutions/school-trusts`) rather than repeating identical keyword boilerplate on every URL.
- Metrics requiring external webmaster/ads access (`search volume`, `KD`, `CPC`, `actual GSC impressions/clicks/CTR`): **Not verified** — review and enrich weekly once Google Search Console and Bing Webmaster Tools collect post-launch telemetry.
- **No doorway city/state pages:** Do not generate templated city pages (`/school-erp-lucknow`, `/school-erp-jaipur`, etc.). Publish regional pages only where DronaIQ has real local documentation, board-specific regulatory value, or named customer evidence.

### 4.3 Compliance Guidance Disclaimer (DPDP, CBSE Appendix IX, TRAI DLT)
- **DPDP Act 2023 & Rules (India):** Official guidance is published by MeitY (`https://www.meity.gov.in`). DronaIQ enforces technical controls in software (per-tenant Postgres RLS isolation, guardian photo-consent gating on public galleries, audit logging, PII minimization before AI calls), **but software configuration alone does not guarantee legal compliance**. Schools require independent legal/DPO review for notices, grievance redressal, and institutional policies.
- **CBSE Appendix IX Mandatory Public Disclosure:** Governed by CBSE Affiliation Bye-Laws & Circulars (`https://cbse.gov.in`). DronaIQ structures Appendix IX fields and triggers 60/30/7-day document expiry alerts; accuracy and statutory filing remain the school's responsibility.
- **TRAI DLT & WhatsApp Business:** Bulk commercial/transactional SMS in India is regulated under TRAI TCCCPR (DLT entity/header/template registration via telecom DLT portals). Schools retain responsibility for entity registration, template approvals, and opt-in consent.

---

## 5. Technical SEO, Mobile Readiness & Performance Audit

- **Crawlability & Orphan Check:** All 67 indexable URLs are reachable from header navigation, footer links, `/platform`, `/integrations`, and category `More in ...` cross-links in `EditorialPage`. Authenticated (`/portal`, `/dashboard`, `/hq`) and sandbox (`/demo`) areas are separated cleanly.
- **Mobile Readiness:** Responsive Tailwind utilities (`max-w-[84rem]`, fluid grids, `MobileNav` accessible drawer) render readable copy across mobile and desktop viewports with zero hidden CSS-only desktop content.
- **Core Web Vitals (Code Inspection vs Field Measurement):**
  - *Verified in code:* Local self-hosted fonts via `next/font/local` with `display: "swap"` ([`app/layout.tsx`](../app/layout.tsx)); above-the-fold homepage hero uses `next/image` with explicit dimensions and `priority` ([`app/(marketing)/page.tsx`](../app/(marketing)/page.tsx)); below-the-fold images lazy-load cleanly; static `1200x630` PNG OG cards avoid runtime WASM font/image CPU spikes on the 3 GB MilesWeb host.
  - *Not verified:* Live production **LCP, INP, and CLS** scores from real mobile devices (requires CrUX / PageSpeed Insights / Lighthouse run against live `https://dronaiq.in` after deploy).

---

## 6. Deployment, IndexNow & Search Operations Checklist

### 6.1 Before Deployment (Secrets & Config)
1. Set production secrets in GitHub Actions and MilesWeb cPanel (`NEXT_PUBLIC_PLATFORM_URL=https://dronaiq.in`, `NEXT_PUBLIC_DEMO_URL=https://demo-cbse.dronaiq.in`, `PLATFORM_ROOT_DOMAIN=dronaiq.in`, `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`).
2. Generate `INDEXNOW_KEY` (e.g. `openssl rand -hex 16` -> 32 lowercase hex chars, matching `[A-Za-z0-9-]{8,128}`) and configure it in **MilesWeb cPanel → Setup Node.js App → Environment variables** (and in local `.env.local` if submitting via CLI). Never add it to `robots.txt` or invent `/host`.
3. Verify `verify` and `deploy` jobs pass cleanly in [`.github/workflows/deploy.yml`](../.github/workflows/deploy.yml).

### 6.2 Immediately After Deployment
Verify on the live origin (`curl -i`):
- `https://dronaiq.in/` -> `200`, `<link rel="canonical" href="https://dronaiq.in">`, JSON-LD `Organization` + `WebSite` + `SoftwareApplication`.
- `https://www.dronaiq.in/` and `http://dronaiq.in/` -> `308` redirect to `https://dronaiq.in/`.
- `https://dronaiq.in/robots.txt` -> `200 text/plain`, declares `Sitemap: https://dronaiq.in/sitemap.xml`, disallows `/api/` and `/auth/`.
- `https://dronaiq.in/sitemap.xml` -> `200 application/xml`, contains only canonical `https://dronaiq.in` public indexable URLs (zero `/colleges`, `/demo*`, `/login`, `/signup`, `/portal*`, `/hq*`).
- `https://dronaiq.in/<INDEXNOW_KEY>.txt` -> `200 text/plain; charset=utf-8`, body equals `<INDEXNOW_KEY>` verbatim.
- `https://dronaiq.in/colleges`, `/demo`, `/login`, `/signup` -> `200`, carry `<meta name="robots" content="noindex, ...">` and matching `X-Robots-Tag`.
- `https://dronaiq.in/portal/principal` & `https://dronaiq.in/hq` -> redirect/404 unauthenticated and carry `X-Robots-Tag: noindex, nofollow`.

### 6.3 Search Console & Bing Webmaster Setup
- **Google Search Console:**
  1. Add a **Domain property** (`dronaiq.in`) via DNS TXT verification (recommended so wildcard behavior & `www` redirects can be inspected cleanly).
  2. Submit `https://dronaiq.in/sitemap.xml` under **Indexing → Sitemaps**.
  3. Run **URL Inspection** on `/`, `/platform`, `/pricing`, `/dpdp-readiness-check`, and one `/platform/[slug]` URL to verify canonical selection matches Google-declared canonical.
  4. Review **Page indexing**, **Crawl stats**, **Core Web Vitals**, **Manual actions**, and **Security issues** weekly; use **Search performance → Queries & Pages** to replace `Not verified` keyword metrics with real Indian impressions and CTR.
- **Bing Webmaster Tools & IndexNow:**
  1. Verify `https://dronaiq.in` in Bing Webmaster Tools (DNS CNAME/TXT or GSC import).
  2. Submit `https://dronaiq.in/sitemap.xml`.
  3. Trigger initial IndexNow ping after deploy (only when URLs are newly published, meaningfully updated, or retired):
     ```bash
     npx tsx --env-file=.env.local scripts/indexnow-submit.ts /platform /pricing
     ```
     Or submit all 67 sitemap URLs cleanly (capped at 10,000/batch):
     ```bash
     npx tsx --env-file=.env.local scripts/indexnow-submit.ts
     ```
     *(Or POST `/api/v1/hq/seo/indexnow` as an authenticated Platform Admin with `{ "urls": [...] }`.)*
  4. Monitor **IndexNow** and **Crawl Control** reports in Bing Webmaster Tools. Note: a `200`/`202` response confirms **notification receipt only**—never treat IndexNow acceptance as guaranteed Bing or Google indexing.

### 6.4 Ongoing SEO Maintenance Playbook
- **Adding a new public marketing route:** Add the route to [`lib/marketing/catalog.ts`](../lib/marketing/catalog.ts) or static App Router page, register it in [`lib/seo/registry.ts`](../lib/seo/registry.ts) (`INDEXABLE_ROUTES`), add unique title/description/OG metadata via `buildMarketingMetadata()`, wire internal navigation links (no orphans), run `npm test`, deploy, and ping IndexNow for the new URL only.
- **Retiring or moving a URL:** Add a `308` redirect in `next.config.ts` / `proxy.ts` to the replacement canonical URL, remove the old URL from `INDEXABLE_ROUTES` (`sitemap.xml`), and notify IndexNow of the removed/updated URL.
- **Removing an already-indexed accidental URL:** Ensure it returns `noindex` (and **do not** block it in `robots.txt` until Google/Bing re-crawls and drops it from the index; use GSC **Removals → Temporary removal** alongside `noindex` or `410`/`308` if urgent).
- **Preventing preview/draft leaks:** Any preview/sandbox routes must be added to `EXCLUDED_ROUTES` in `lib/seo/registry.ts`, return `robots: { index: false, follow: ... }` + `X-Robots-Tag`, and stay out of `INDEXABLE_ROUTES` and `sitemap.xml` (enforced by automated tests in `tests/unit/seo.test.ts`).
