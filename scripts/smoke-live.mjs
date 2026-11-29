/* Post-deploy smoke test.
 *   PLATFORM_URL=https://dronaiq.in DEMO_URL=https://demo-cbse.dronaiq.in npm run smoke:live
 * Read-only: public GETs, plus unauthenticated requests that must be REFUSED. Exits 1 if any check fails. Sends no secrets. */
import { pathToFileURL } from "node:url";

const join = (base, path) => new URL(path, base.endsWith("/") ? base : base + "/").toString();

export function buildChecks(platformUrl, demoUrl) {
  const P = (p) => join(platformUrl, p), D = (p) => join(demoUrl, p);
  const ok200 = (name, url, extra) => ({ name, url, expect: "200", method: "GET", pass: (r) => r.status === 200 && (extra ? extra(r) : true) });
  return [
    ok200("platform home", P("/")),
    ok200("pricing", P("/pricing")),
    ok200("DPDP readiness check", P("/dpdp-readiness-check")),
    { ...ok200("health", P("/api/health"), (r) => {
        try { const j = JSON.parse(r.body); return j.status === "ok" && Object.keys(j).sort().join() === "status,timestamp" && !Number.isNaN(Date.parse(j.timestamp)); } catch { return false; }
      }), expect: "200 {status:ok,timestamp}" },
    ok200("platform /demo renders demo-cbse", P("/demo"), (r) => /Drona Public School/.test(r.body)),
    ok200("login page", P("/login")),
    ok200("demo-cbse home", D("/"), (r) => /Drona Public School/.test(r.body)),
    ok200("demo-cbse mandatory disclosure", D("/mandatory-public-disclosure")),
    { name: "admin redirects to login", url: P("/admin"), method: "GET", expect: "30x → /login | /dashboard | /admin/login",
      pass: (r) => {
        if (![302, 307, 308].includes(r.status) || !r.location) return false;
        try { const to = new URL(r.location, P("/admin")); return to.host === new URL(platformUrl).host && ["/admin/login", "/login", "/dashboard"].includes(to.pathname); } catch { return false; }
      } },
    ...["daily", "certificate-expiry", "domain-events"].map((n) => ({ name: `cron ${n} refuses anonymous`, url: P(`/api/cron/${n}`), method: "GET", expect: "401", pass: (r) => r.status === 401 })),
    { name: "cron refuses a wrong bearer", url: P("/api/cron/daily"), method: "GET", headers: { authorization: "Bearer not-the-secret" }, expect: "401", pass: (r) => r.status === 401 },
    { name: "payments webhook refuses unsigned", url: P("/api/webhooks/payments"), method: "POST", body: "{}", expect: "401", pass: (r) => r.status === 401 },
    { name: "whatsapp webhook refuses unsigned", url: P("/api/webhooks/whatsapp"), method: "POST", body: "{}", headers: { "x-hub-signature-256": "sha256=00" }, expect: "401", pass: (r) => r.status === 401 },
  ];
}

export async function runSmoke({ platformUrl, demoUrl, fetchImpl = fetch, timeoutMs = 15000 }) {
  const results = [];
  for (const c of buildChecks(platformUrl, demoUrl)) {
    let detail, passed = false;
    try {
      const res = await fetchImpl(c.url, {
        method: c.method, redirect: "manual", body: c.body, signal: AbortSignal.timeout(timeoutMs),
        headers: { "user-agent": "dronaiq-smoke/1", ...(c.body ? { "content-type": "application/json" } : {}), ...(c.headers ?? {}) },
      });
      const r = { status: res.status, location: res.headers.get("location"), body: c.method === "GET" && res.status === 200 ? await res.text() : "" };
      passed = c.pass(r); detail = `HTTP ${r.status}`;
    } catch (e) { detail = `error: ${e?.cause?.code ?? e?.name ?? "request failed"}`; }
    results.push({ name: c.name, url: c.url, expect: c.expect, passed, detail });
  }
  return results;
}

function readConfig(argv, env) {
  const get = (flag, key) => { const i = argv.indexOf(flag); return i >= 0 ? argv[i + 1] : env[key]; };
  const platformUrl = get("--platform", "PLATFORM_URL"), demoUrl = get("--demo", "DEMO_URL");
  if (!platformUrl || !demoUrl) throw new Error("Set PLATFORM_URL and DEMO_URL, e.g. PLATFORM_URL=https://dronaiq.in DEMO_URL=https://demo-cbse.dronaiq.in npm run smoke:live");
  for (const u of [platformUrl, demoUrl]) { try { new URL(u); } catch { throw new Error(`Not a valid URL: ${u}`); } }
  return { platformUrl, demoUrl };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const results = await runSmoke(readConfig(process.argv.slice(2), process.env));
    for (const r of results) console.log(`${r.passed ? "PASS" : "FAIL"}  ${r.name.padEnd(36)} ${r.detail.padEnd(14)} (expected ${r.expect})`);
    const failed = results.filter((r) => !r.passed);
    console.log(failed.length ? `\n${failed.length} of ${results.length} checks FAILED` : `\nAll ${results.length} checks passed`);
    process.exit(failed.length ? 1 : 0);
  } catch (e) { console.error(e.message); process.exit(1); }
}
