# DronaIQ production deployment: MilesWeb + Supabase (Mumbai)

Target: `https://dronaiq.in` (platform, marketing, `/admin`) and `https://<slug>.dronaiq.in` (school sites), one Node.js app.
Work top to bottom. Every step has a check; do not continue past a failed check.

> **Assumptions to confirm with MilesWeb before you start** (their plans differ): the plan includes cPanel **Setup Node.js App** (CloudLinux + Passenger) with Node.js 20 or newer; it allows a **wildcard subdomain** (`*.dronaiq.in`) pointing at the same app; and you can get a **wildcard SSL certificate**. If any answer is no, use a MilesWeb VPS (nginx + `node server.cjs` under pm2/systemd) and the nginx variants below.

---

## 0. What you run, and where

| Task | Where | Command |
|---|---|---|
| Migrations, demo seed, smoke test | **Your PC** (project folder, `.env.local`) | `npm run db:migrate`, `npm run seed:demo`, `npm run seed:demo:admin`, `npm run smoke:live` |
| The web app | **MilesWeb** Node.js app | `server.cjs` (the startup file) |
| Cron jobs | **MilesWeb** cPanel → Cron Jobs | `curl` with the cron secret |

`DATABASE_URL` and `DEMO_ADMIN_PASSWORD` live only in your PC's `.env.local`. **Never** put them in the MilesWeb app.

`AI_KEY_ENCRYPTION_KEY` (required only if a school adds its own AI provider key) is 32 random bytes, base64 encoded (generate with `node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"`). It encrypts the schools' saved API keys, so keep a copy somewhere safe: if it is lost or changed, those keys must be entered again. Set it in the MilesWeb app environment, never in the repository.

`INTEGRATION_CREDENTIAL_KEY` (required before any school stores a provider credential in Integrations) is 32 random bytes, base64 encoded, generated the same way, with `INTEGRATION_CREDENTIAL_KEY_ID` (default `k1`). It encrypts provider keys, tokens and webhook secrets; a copy kept offline is essential because credentials cannot be recovered without it. To change it, move the old one to `INTEGRATION_CREDENTIAL_KEY_PREV` / `INTEGRATION_CREDENTIAL_KEY_PREV_ID`, set the new one as current, re-enter each credential, then remove the previous key. Set it in the MilesWeb app environment, never in the repo. Also block outbound connections to private address ranges at the firewall (second layer behind the app's own address guard).

`DEMO_SEED_PASSWORD` (optional, local only) sets one password for the four users the demo-school seeder creates (`npm run seed:demo:school -- --confirm-demo-seed`). Without it each new user gets a random password, printed once at the end of the run. Never put it in the MilesWeb app.

## 1. Pre-flight on your PC

```bash
npm install            # picks up the new "pg" dependency
npm run typecheck && npm run lint && npm test && npm run build
```
Expected: all green (387+ tests).

## 2. Supabase (Mumbai, `ap-south-1`)

1. **Keys.** Project Settings → API: copy the project URL, the anon key and the service-role key into `.env.local` (service-role is server-only; it is the only key that can bypass RLS).
2. **`DATABASE_URL`.** Project Settings → Database → Connection string. Use the **direct** connection (port 5432) or the **session pooler** (5432). Do **not** use the transaction pooler (6543): migrations need session features. Put it in `.env.local` as `DATABASE_URL=postgresql://postgres:<password>@<host>:5432/postgres`.
3. **Auth settings** (Authentication → Sign In / Providers, URL Configuration, Emails):
   - Site URL: `https://dronaiq.in`
   - Redirect URLs: `https://dronaiq.in/auth/callback` and, for local testing, `http://localhost:3000/auth/callback`
   - Keep **"Allow new users to sign up" on** and **"Confirm email" on**: schools start their free trial from `/signup` (email or Google), and invited teachers and parents create their login from the invite link. The console sign-in (`/admin/login`) still never creates users.
   - Google: turn on the Google provider and paste the Client ID and Client secret from section 2a.
   - Email templates (subject → file in `supabase/templates/`): Confirm signup → `signup.html`, Invite user → `invite.html`, Magic link → `otp.html`, Change email address → `change_email.html`, Reset password → `reset_pass.html`, Reauthentication → `reauth.html`. Set the email OTP length to 6. The sign-up and reset templates show the 6-digit code (`{{ .Token }}`) as well as the link: sign-up and "forgot password" now ask for that code on the page, so **paste the updated `signup.html` and `reset_pass.html` into Supabase whenever they change**.
   - SMTP: configure custom SMTP (sender `no-reply@dronaiq.in`) and add SPF, DKIM, DMARC for `dronaiq.in`. The built-in Supabase mailer is rate-limited and not for production.
4. **Run the migrations**:
   ```bash
   npm run db:migrate -- --dry-run      # shows what would run, in order
   npm run db:migrate
   ```
   - Runs `001`–`019` in strict numeric order (`017` before `018`, then `019`), each in its own transaction, recorded in `dronaiq_ops.schema_migrations` with a checksum. Safe to re-run: it applies only what is pending.
   - **If some migrations were already applied by hand** (for example `001`–`010` through the SQL editor), the runner stops and asks for a baseline instead of guessing. Run once: `npm run db:migrate -- --baseline-through 10`, then `npm run db:migrate`.
   - If you edit an already-applied migration the runner refuses to continue. Add a new migration instead.
   - TLS is on; the server certificate is not verified unless you set `DATABASE_SSL_CA=<path to Supabase CA .pem>` (download it from the same Database settings page).
5. **Seed the demo school and its principal**:
   ```bash
   # .env.local must contain DEMO_ADMIN_PASSWORD (12+ characters)
   npm run seed:demo
   npm run seed:demo:admin
   ```
   Demo login: `principal@demo-cbse.dronaiq.in` with the password you set. The UPI VPA `demoschool@upi` / payee `Demo CBSE Academy` are stored on the demo school's `fee_recovery` entitlement. Re-running only resets that password and keeps everything else.
   **Before real schools use the platform, change the demo password or disable the account.**

## 2a. Google sign-in (Google Cloud Console)

1. Create a project "DronaIQ" at console.cloud.google.com.
2. **OAuth consent screen** (Google Auth Platform → Branding): app name DronaIQ, support email `support@dronaiq.in`, logo, home page `https://dronaiq.in`, privacy page `https://dronaiq.in/company/security`, authorised domain `dronaiq.in`. Audience: External. Scopes: only `openid`, `email`, `profile` (no verification needed for these). Publish the app (Testing mode lets only listed test users sign in).
3. **Clients → Create client → Web application**:
   - Authorised JavaScript origins: `https://dronaiq.in` (and `http://localhost:3000` for local testing)
   - Authorised redirect URI: `https://xqyzctohmtlvsaklcdfv.supabase.co/auth/v1/callback` (Google returns to Supabase, which then returns to `https://dronaiq.in/auth/callback`)
4. Copy the Client ID and Client secret into Supabase → Authentication → Providers → Google.
5. **Check**: on `/login`, "Continue with Google" shows the account picker and lands you in your workspace.

## 3. DNS and SSL

| Record | Name | Value |
|---|---|---|
| A | `@` | MilesWeb server IP |
| A | `www` | same IP |
| A | `*` | same IP (wildcard for `<slug>.dronaiq.in`) |

SSL must cover `dronaiq.in` **and** `*.dronaiq.in`. AutoSSL on shared cPanel usually cannot issue wildcards; buy a wildcard certificate from MilesWeb, or put the domain behind Cloudflare (free wildcard edge certificate). If Cloudflare proxies **all** traffic, set `TRUST_CLOUDFLARE_IP=true` instead of relying on `TRUSTED_PROXY_HOPS` (see section 5).

## 4. Create the Node.js app (on the same MilesWeb plan as GateIQ)

**Shared budget.** GateIQ and DronaIQ share one account limit: 3 vCPU, 3 GB memory, 200 running processes (threads count). The first DronaIQ deploy crashed because an unpinned Next.js server opened one thread per host core (200+). `npm start` (scripts/start-server.mjs) now starts DronaIQ pinned to two cores with capped threads (about a dozen), a 384 MB heap and a watchdog that restarts it above 800 MB. Never run `next build` or `npx next start` on the server.

| | GateIQ | DronaIQ | Left for mail, cron, panel |
|---|---|---|---|
| Memory | up to ~1.8 GB (set `GY_MAX_RSS_MB=1800` on GateIQ) | up to 0.8 GB (`DQ_MAX_RSS_MB`) | ~0.4 GB |
| Threads | ~40 (measured) | ~12–20 | rest of 200 |

1. **Build on GitHub.** Repository → Settings → Secrets and variables → Actions → **Variables**: `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` (the publishable key), optionally `NEXT_PUBLIC_MARKETING_WHATSAPP`, `NEXT_PUBLIC_SUPPORT_EMAIL`, `S3_PUBLIC_BASE_URL`. Then Actions → **Build for MilesWeb** → Run workflow. It publishes the built app to the `prod-build` branch and deploys nothing.
2. **Create the app** in the MilesWeb panel → Node.js: Node 22, Production, application root `dronaiq`, domain `dronaiq.in`, start command `node scripts/start-server.mjs` (`npm start` also works but keeps an extra npm process alive; where the panel asks for a startup file, use `server.cjs`, which runs the same script). Measured in CI after 332 page loads: 19 threads and 374 MB for the server. Same settings style as GateIQ.
3. **Get the code** (Terminal / SSH in the app root): `git clone -b prod-build https://github.com/MasteriNeuron/DronaIQ.git .` (or `git fetch origin prod-build && git reset --hard origin/prod-build` later).
4. **Environment variables**: add every variable from section 5 in the app's panel, **or** put them in `~/.dronaiq.env` in the app account's home folder (one `KEY=value` per line, `chmod 600 ~/.dronaiq.env`). The start script reads that file on every start, so it survives each new release folder; a value set in the panel wins over the file. Server-only secrets live only on the server, never in GitHub variables. Check the start log for `[start-server] read N settings from …/.dronaiq.env`.
5. **Install once**: `npm ci --omit=dev --no-audit --no-fund` (do it when GateIQ is quiet; npm briefly opens many threads). Re-run only when `package-lock.json` changes.
6. **Start / Restart** the app. Check: `https://dronaiq.in/api/health` returns `200` with `{"status":"ok",...}`, and the panel's Running Processes stays well under 200.
7. **Wildcard subdomain**: point `*.dronaiq.in` at the same app so `<slug>.dronaiq.in` (school websites) reaches it. Ask MilesWeb support if the panel cannot do it.

## 5. Production environment variables

Required:

| Variable | Value / note |
|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | project URL (build time) |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | anon key (build time) |
| `SUPABASE_SERVICE_ROLE_KEY` | service-role key. Server only. |
| `LIBRARY_STORAGE_BUCKET` | name of the private Supabase Storage bucket for licensed library e-books. Without it digital access is refused (503). |
| `PLATFORM_ROOT_DOMAIN` | `dronaiq.in` |
| `SCHOOL_SUBDOMAINS` | leave unset on MilesWeb: school websites are served at `dronaiq.in/s/<school>` because shared hosting has no wildcard subdomain. Set `1` only on hosting with `*.dronaiq.in` pointed at the app, to use `<school>.dronaiq.in` instead. |
| `NEXT_PUBLIC_PLATFORM_URL` | `https://dronaiq.in` (build time) |
| `FEE_OFFICE_POSTING` | leave unset. Posting of office receipts, reversals and refunds stays off until the school's accountant approves (`docs/DRONAIQ_ACCOUNTING_POSTING_REVIEW.md`). Then `<tenant-id>:YYYY-MM-DD`. |
| `NEXT_PUBLIC_DEMO_URL` | `https://demo-cbse.dronaiq.in` (build time) |
| `TRUSTED_PROXY_HOPS` | `1`. Requires that a proxy in front of Node **appends** the real client IP to `X-Forwarded-For`. If none does, rate limits and audit IP hashes fall into one shared "unknown" bucket (safe but coarse). Never set it higher than the number of proxies you really have. |
| `TRUST_CLOUDFLARE_IP` | `false`. `true` only if **all** traffic comes through Cloudflare. |
| `AUDIT_IP_HASH_SECRET` | 32+ random characters. Do not rotate casually: old hashes stop matching. |
| `CRON_SECRET` | 32+ random characters (the cron bearer token) |
| `INTEGRATION_KEY_SECRET` | 32+ random characters. Master secret for Tally, ADMS and GPS credentials; **changing it invalidates every issued device credential**. |
| `WHATSAPP_TOKEN_KEYS` | `1:<base64 of 32 random bytes>`. **Back this up offline**: losing it makes stored WhatsApp tokens unrecoverable. Add `,2:<new key>` to rotate. |
| `S3_ENDPOINT`, `S3_REGION`, `S3_BUCKET_NAME`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`, `S3_PUBLIC_BASE_URL` | Backblaze B2 media |
| `PAYMENT_WEBHOOK_SECRET` | shared secret with the payment gateway |
| `WHATSAPP_APP_SECRET`, `WHATSAPP_WEBHOOK_VERIFY_TOKEN` | from your Meta app |

School parent-fee gateway (only when online fee payment is switched on): `RAZORPAY_WEBHOOK_SECRET` and `CASHFREE_WEBHOOK_SECRET` (the secret configured on each provider webhook; callbacks are accepted only with a valid raw-body HMAC), plus `RAZORPAY_KEY_ID` / `RAZORPAY_KEY_SECRET` and `CASHFREE_APP_ID` / `CASHFREE_SECRET_KEY` / `CASHFREE_ENV` (`production` or leave unset for sandbox) so the server can create school-fee orders. Webhook URLs: `https://<your-domain>/api/v1/payments/webhooks/razorpay` and `.../cashfree`.

DronaIQ platform subscription billing uses its own Razorpay merchant credentials: `PLATFORM_RAZORPAY_KEY_ID`, `PLATFORM_RAZORPAY_KEY_SECRET`, and `PLATFORM_RAZORPAY_WEBHOOK_SECRET`. Set all three to the platform merchant's values; do not use a school's gateway configuration. The platform API credentials fall back to the shared `RAZORPAY_KEY_ID` / `RAZORPAY_KEY_SECRET` only when both platform API variables are unset; a partial key pair does not fall back. The webhook secret falls back to `RAZORPAY_WEBHOOK_SECRET` only when `PLATFORM_RAZORPAY_WEBHOOK_SECRET` is unset. Any shared fallback emits a non-secret warning in production. Configure the platform webhook at the Razorpay webhook URL, using the platform merchant's webhook secret. Keep all secrets server-side and never put them in `NEXT_PUBLIC_*` variables.

Optional: `EMAIL_FROM` (default `DronaIQ <no-reply@dronaiq.in>`), `NOTIFICATION_HASH_SECRET` (defaults to `AUDIT_IP_HASH_SECRET`), `COMMS_DLT_WEBHOOK_SECRET` (HMAC secret for the DLT provider callback), `WHATSAPP_RATES_JSON`, `NEXT_PUBLIC_MARKETING_WHATSAPP`, `PLATFORM_EXTRA_HOSTS`, `INDEXNOW_KEY` (public IndexNow verification key matching `[A-Za-z0-9-]{8,128}`, served automatically at `https://dronaiq.in/<INDEXNOW_KEY>.txt`). `GOOGLE_SITE_VERIFICATION` and `BING_SITE_VERIFICATION` (the content value of the ownership meta tag that Google Search Console and Bing Webmaster Tools give you; added to dronaiq.in pages only), `DRONAIQ_SOCIAL_LINKS` (DronaIQ's own public profile links, comma separated, listed as `sameAs` in the Organization data; leave empty if none). `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN` (optional shared Redis REST store for multi-instance public certificate-verification rate limiting; falls back to process-local memory limit when unset). `CLOUDFLARE_ZONE_ID` and `CLOUDFLARE_API_TOKEN` (both or neither: after a school page is published, unpublished or expires, the exact page URLs on the school's verified custom domain are purged from the CDN; the token needs only the Cache Purge permission on that zone; without them only the Next.js cache is refreshed).

Website publishing (module 1): scheduled publishing and expiry run from cron, once a minute is enough: `curl -fsS -H "Authorization: Bearer $CRON_SECRET" https://dronaiq.in/api/cron/site-schedule`. The state is in the database, so a missed minute only delays publication and a repeated call does nothing.
Website forms, domains and analytics (module 1): three more cron calls, same bearer token. `/api/cron/site-forms` every 5 minutes (makes enquiry receipts agree with the event outbox and erases form answers past their retention date). `/api/cron/site-domains` every 5 minutes (checks custom-domain ownership, routing and certificate status, and the renewal window). `/api/cron/site-analytics` once a day (erases counters past each school's retention window). All are safe to repeat. Custom domains: `DOMAIN_CNAME_TARGET` (the host name schools point their domain at) and/or `DOMAIN_A_RECORDS` (comma-separated addresses), used only to check that a school's domain reaches the platform. A domain never becomes active until a certificate provider adapter is installed in the deployment; without one it stays out of service with the reason `tls_provider_unavailable`. Analytics visitor hashes use `AUDIT_IP_HASH_SECRET`; without it page views are counted but unique visitors are not.


Eklavya (DronaIQ's support assistant, `/api/eklavya/*`): `DEEPSEEK_API_KEY` (required for AI answers; without it Eklavya answers from the FAQ only), `DEEPSEEK_MODEL` (default `deepseek-chat`), `DEEPSEEK_BASE_URL` (default `https://api.deepseek.com`), `TELEGRAM_BOT_TOKEN` and `TELEGRAM_ADMIN_CHAT_ID` (new-ticket, live-chat and abuse alerts to the team; optional), `EKLAVYA_TELEGRAM_BOT` (the bot's username without `@`, for the "Talk to a person" Telegram link; optional, WhatsApp is always offered via `NEXT_PUBLIC_MARKETING_WHATSAPP`), `NEXT_PUBLIC_SUPPORT_EMAIL` (default `support@dronaiq.in`). Tickets are stored in Supabase (migration 044) and listed at `/hq/support`.

Aira, the school assistant (see `docs/AIRA.md`): chats are kept in one SQLite file per school on the server's disk, outside the deploy folder. `AIRA_CHAT_DIR` (default `~/data/aira`; never inside `~/deploys`), `AIRA_VISITOR_SALT` (32+ random characters; defaults to a value derived from `AUDIT_IP_HASH_SECRET`; do not rotate casually, as it identifies paused visitors), `AIRA_CHAT_MAX_OPEN` (`400`, school files kept open; above it only files idle for 30 s are closed), `AIRA_CHAT_HARD_MAX` (`1200`, true ceiling; each open file uses 3 file handles, so keep `ulimit -n` above 3 x this + 500), `AIRA_CHAT_JOURNAL` (`wal`; `delete` uses 1 handle per file on hosts with a low handle limit), `AIRA_CHAT_FLUSH_MS` (`1000`, how often queued messages are written), `AIRA_MAX_PACKS` (`2000`, schools whose facts are kept in memory), `AIRA_SCHOOL_PER_MIN` (`3000`, questions per school per minute), `AIRA_AI_MODE` (unset = answers worded from the school's facts; `rewrite` = DeepSeek polishes the wording and translates, which costs money per question; needs `DEEPSEEK_API_KEY`), `AIRA_AI_CONCURRENCY` (`8`, model calls at once; extra questions skip the model). `AIRA_PREVIEW=1` turns on the development gallery at `/aira-preview` — **never set it in production**. Nightly cron: `curl -fsS -H "Authorization: Bearer $CRON_SECRET" https://dronaiq.in/api/cron/aira` after midnight IST (purges old chats, copies each school's chat file to B2 under `tenants/<school>/private/aira-chats/`).

Server limits (optional, defaults shown): `DQ_CPUS` (`0-1`, cores the server may use; `all` turns pinning off), `DQ_HEAP_MB` (`384`), `DQ_MAX_RSS_MB` (`800`, watchdog restart threshold).

CI only: `DQ_UI_FIXTURES=1` turns on the phone-dock screenshot fixtures at `/dev/dock/*`. **Never set it in production**; without it those pages are a 404.

Generate secrets: `openssl rand -base64 36` (secrets) and `openssl rand -base64 32` (the WhatsApp key bytes).

## 6. ADMS (eSSL / ZKTeco) push: `/iclock/cdata`

Devices call fixed paths (`/iclock/cdata`, `/iclock/getrequest`, `/iclock/devicecmd`) with their serial in `?SN=`. DronaIQ's handlers live at `/api/integrations/adms/<slug>/<op>`, so the web server must translate, taking `<slug>` from the school's host name (point each device at `https://<slug>.dronaiq.in`, port 443).

**Apache / LiteSpeed (cPanel), `.htaccess` in the app's document root**
```apache
RewriteEngine On
RewriteCond %{HTTP_HOST} ^([a-z0-9-]+)\.dronaiq\.in$ [NC]
RewriteRule ^iclock/(cdata|getrequest|devicecmd)$ /api/integrations/adms/%1/$1 [L,QSA,NC]
```

**nginx (VPS)**
```nginx
server_name  ~^(?<slug>[a-z0-9-]+)\.dronaiq\.in$;
location ~ ^/iclock/(cdata|getrequest|devicecmd)$ {
    proxy_pass http://127.0.0.1:3000/api/integrations/adms/$slug/$1$is_args$args;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
}
```

**Verify** (must be `401`, not `404`): `curl -i "https://demo-cbse.dronaiq.in/iclock/cdata?SN=TEST12345"`. A `404` means the rewrite is not reaching Node (under Passenger the original URL can bypass `.htaccess`); ask MilesWeb support, or use a VPS with nginx.

**Authentication caveat.** Every request must carry the device credential (`?token=`, `X-Device-Token`, `Authorization: Bearer`, or a signed body). Stock eSSL/ZKTeco firmware cannot add these itself. Either (a) your proxy injects the token per serial number (nginx `map $arg_SN $dq_token { ... }` plus `proxy_set_header X-Device-Token $dq_token;`, with the map file generated when you register each device in `/admin/integrations`), or (b) use the Phase 5 local bridge, which signs requests. Plain shared hosting can do neither (a) nor reliably the rewrite, so use a VPS if you plan to connect devices directly.

## 7. Cron jobs (cPanel → Cron Jobs)

The routes accept `GET` with `Authorization: Bearer <CRON_SECRET>` and answer `401` otherwise. cPanel cron does not see the app's environment, so keep the secret in a private file:

```bash
printf '%s' 'PASTE_THE_SAME_CRON_SECRET' > ~/.dronaiq_cron && chmod 600 ~/.dronaiq_cron
date    # note the server time zone: cron times below are server time
```

| Job | Schedule (server time = UTC) | Command |
|---|---|---|
| Daily: late fees, DPDP age-18 and erasure, transport, Principal Pulse | `30 0 * * *` (06:00 IST) | `curl -fsS -m 120 -H "Authorization: Bearer $(cat $HOME/.dronaiq_cron)" https://dronaiq.in/api/cron/daily >/dev/null` |
| Certificate expiry events (60/30/7 days, expiry) | `45 0 * * *` (06:15 IST) | `curl -fsS -m 60 -H "Authorization: Bearer $(cat $HOME/.dronaiq_cron)" https://dronaiq.in/api/cron/certificate-expiry >/dev/null` |
| Document expiry reminders and abandoned-upload sweep (30/7/1/0 days) | `50 0 * * *` (06:20 IST) | `curl -fsS -m 60 -H "Authorization: Bearer $(cat $HOME/.dronaiq_cron)" https://dronaiq.in/api/cron/document-expiry >/dev/null` |
| Event outbox (lead capture, reminders, alerts) | `*/5 * * * *` | `curl -fsS -m 60 -H "Authorization: Bearer $(cat $HOME/.dronaiq_cron)" https://dronaiq.in/api/cron/domain-events >/dev/null` |
| Admissions CRM (expires unanswered offers and promotes the waitlist, pushes queued hand-offs and parent messages, erases data past retention) | `*/5 * * * *` | `curl -fsS -m 120 -H "Authorization: Bearer $(cat $HOME/.dronaiq_cron)" https://dronaiq.in/api/cron/admissions >/dev/null` |
| Scheduled reports (runs every due schedule, expires old snapshots) | `5 * * * *` | `curl -fsS -m 120 -H "Authorization: Bearer $(cat $HOME/.dronaiq_cron)" https://dronaiq.in/api/cron/reports >/dev/null` |
| Identity: expire access requests, temporary grants and extra roles | `10 * * * *` | `curl -fsS -m 120 -H "Authorization: Bearer $(cat $HOME/.dronaiq_cron)" https://dronaiq.in/api/cron/iam >/dev/null` |
| Workflow automation (starts workflows from events, runs due steps, fires schedules, sends approval reminders, escalates and expires approvals, tracks task SLAs, purges old run history) | `* * * * *` | `curl -fsS -m 120 -H "Authorization: Bearer $(cat $HOME/.dronaiq_cron)" https://dronaiq.in/api/cron/workflow >/dev/null` |
| Hostel & boarding (expires unanswered offers and visits, marks late returns from leave overdue then missing and tells the warden and guardians once) | `*/10 * * * *` | `curl -fsS -m 60 -H "Authorization: Bearer $(cat $HOME/.dronaiq_cron)" https://dronaiq.in/api/cron/hostel >/dev/null` |
| Cafeteria & POS (expires meal plans past their end date and tells the family once; eligibility is also checked live at every meal) | `20 0 * * *` | `curl -fsS -m 60 -H "Authorization: Bearer $(cat $HOME/.dronaiq_cron)" https://dronaiq.in/api/cron/cafeteria >/dev/null` |
| Alumni & Advancement (closes campaigns past their end date, expires unanswered mentorship requests after 30 days, closes past volunteering opportunities, completes past alumni events; sends nothing and touches no money) | `30 0 * * *` | `curl -fsS -m 60 -H "Authorization: Bearer $(cat $HOME/.dronaiq_cron)" https://dronaiq.in/api/cron/alumni >/dev/null` |
| Student Support & Safeguarding (expires lapsed accommodations, ends expired case access, sends a generic reminder for overdue follow-ups, re-alerts leads to an unacknowledged urgent concern; reads and sends no case content, closes nothing) | `45 0 * * *` | `curl -fsS -m 60 -H "Authorization: Bearer $(cat $HOME/.dronaiq_cron)" https://dronaiq.in/api/cron/student-support >/dev/null` |
| IT Assets & Classroom Devices (marks lapsed AMC, warranty contracts and licences expired, ends expired external-technician duties, queues one generic renewal reminder per contract or licence; retires, assigns and disposes nothing, sends no device or licence detail) | `15 1 * * *` | `curl -fsS -m 60 -H "Authorization: Bearer $(cat $HOME/.dronaiq_cron)" https://dronaiq.in/api/cron/it-assets >/dev/null` |
| Accreditation & Compliance (marks evidence past its validity expired, queues one generic reminder a day for due obligations, expiring evidence, overdue assessments, corrective actions and risk reviews, escalates overdue actions and findings, moves adoptions to renewal-due or lapsed, creates scheduled assessments as drafts, ends expired external-assessor duties; approves, signs, closes and submits nothing, contacts no authority, sends no record detail) | `30 1 * * *` | `curl -fsS -m 60 -H "Authorization: Bearer $(cat $HOME/.dronaiq_cron)" https://dronaiq.in/api/cron/compliance >/dev/null` |
| Campus Helpdesk & Service Desk (records first-response and resolution breaches and at-risk marks once, escalates by stage once as generic in-app notices queued by M18 and never delivered here, closes resolved tickets nobody reopened for a week, sends one reminder to a requester who has waited three days, archives finished tickets after a year; assigns, resolves, approves and cancels nothing on anyone's behalf; no ticket text is in a notice or event; safe to run twice at once) | `*/15 * * * *` | `curl -fsS -m 60 -H "Authorization: Bearer $(cat $HOME/.dronaiq_cron)" https://dronaiq.in/api/cron/helpdesk >/dev/null` |
| Integrations (reads new school events for outbound webhook subscriptions, delivers them signed with back-off, runs due sync jobs, expires old credentials, purges old counters) | `* * * * *` | `curl -fsS -m 120 -H "Authorization: Bearer $(cat $HOME/.dronaiq_cron)" https://dronaiq.in/api/cron/integrations >/dev/null` |
| Communication outbox (sends queued email, SMS, WhatsApp, push and in-app messages; raises alerts for undelivered critical messages; also hands guardian contact-change codes and notices from Module 4 to the outbox before sending and copies each outcome back after, so this job must run every minute for those codes to reach the guardian) | `* * * * *` | `curl -fsS -m 120 -H "Authorization: Bearer $(cat $HOME/.dronaiq_cron)" https://dronaiq.in/api/cron/comms-outbox >/dev/null` |
| Transport live-location retention (physically deletes expired GPS pings) | `7 * * * *` (hourly) | `curl -fsS -m 60 -H "Authorization: Bearer $(cat $HOME/.dronaiq_cron)" https://dronaiq.in/api/cron/transport-gps-prune >/dev/null` |

If the server time zone is IST, use `0 6 * * *` and `15 6 * * *` instead. `-f` makes `curl` fail on 4xx/5xx so cPanel can email you the error. All four jobs are idempotent; a missed run is caught up by the next one. **Check**: run each command once by hand and expect JSON, not `Unauthorized`.

## 8. Post-deploy smoke test (from your PC)

```bash
PLATFORM_URL=https://dronaiq.in DEMO_URL=https://demo-cbse.dronaiq.in npm run smoke:live
```
It is read-only and sends no secrets. It checks `200` on `/`, `/pricing`, `/dpdp-readiness-check`, `/api/health`, the demo school's home and `/mandatory-public-disclosure`; that `/admin` redirects (302/307) to `/admin/login` on your own host; and that the cron routes and both webhooks answer `401` to anonymous callers. Exit code `1` means something failed.

## 9. First-login check

1. Open `https://dronaiq.in/admin/login`, sign in as the demo principal, confirm the Command Centre loads.
2. `/admin/fees`: on an invoice click **QR / AutoPay** → **Generate UPI QR**; the QR is for `demoschool@upi` / Demo CBSE Academy.
3. Sign out. Confirm `/admin` returns to the login page.

## 10. Uptime monitoring and operations

- Monitor `https://dronaiq.in/api/health` (expect `200`, every 1–5 minutes) and the demo school's home page (catches wildcard routing failures).
- Restart: Setup Node.js App → Restart. Logs: the app's Passenger log, plus cPanel Errors.
- Deploying an update: GitHub → Actions → Build for MilesWeb; note the previous `prod-build` commit (your rollback point); on the server `git fetch origin prod-build && git reset --hard origin/prod-build && rm -rf .next/cache`; `npm ci --omit=dev` only if `package-lock.json` changed; run new migrations from your PC; restart; run the smoke test.
- Rollback: `git reset --hard <previous prod-build commit>` on the server and restart. Migrations are forward-only; never edit an applied one.
- Keep offline copies of `WHATSAPP_TOKEN_KEYS`, `INTEGRATION_KEY_SECRET`, `AUDIT_IP_HASH_SECRET` and the Supabase service-role key.

## Go-live checklist

- [ ] Branch checks green on GitHub; Build for MilesWeb published `prod-build`
- [ ] `npm run db:migrate` shows 19 applied; `--dry-run` shows 0 pending
- [ ] Auth: Site URL, redirect URLs, signups on with email confirmation, Google provider, the six templates, SMTP + SPF/DKIM/DMARC
- [ ] DNS `@`, `www`, `*` and a wildcard certificate; `https://anything.dronaiq.in` has no certificate warning
- [ ] All section 5 variables set; `NEXT_PUBLIC_*` set **before** the build
- [ ] `/api/health` returns 200; cron commands run by hand return JSON
- [ ] `https://dronaiq.in/robots.txt`, `https://dronaiq.in/sitemap.xml`, and (if configured) `https://dronaiq.in/<INDEXNOW_KEY>.txt` return 200 on the canonical HTTPS non-www origin
- [ ] `npm run smoke:live` passes
- [ ] Demo password changed or account disabled before onboarding real schools

## Transport GPS devices (vehicle trackers)

Trackers post signed pings to `POST /api/device/transport-gps` (outside `/api/v1`, no cookies). Each vehicle has its own credential:
a school administrator issues or rotates it from the vehicle's GPS credential action (`POST /api/v1/transport/fleet/vehicles/<id>/gps-credential`);
the token is shown once and is derived from `INTEGRATION_KEY_SECRET`, so keep that secret set (32+ characters) or the endpoint answers `503`.
Every request must carry `x-dronaiq-device` (the vehicle id), `x-dronaiq-timestamp` and `x-dronaiq-signature` (HMAC of the body, within 5 minutes).
Rotating or disabling the credential (`DELETE` on the same path) stops the old token at once. Pings older than 24 hours are deleted by the hourly job above;
the daily cron also runs the same prune as a backstop.

Optional status flags (informational only, they do not enable ingestion; the per-vehicle credential does): `TRANSPORT_GPS_PROVIDER_ENABLED` (`true` to show the provider as configured) and `TRANSPORT_GPS_PROVIDER_NAME` (a label shown on the status endpoint).
