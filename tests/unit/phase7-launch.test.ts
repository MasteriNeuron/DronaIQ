import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { GET, HEAD } from "@/app/api/health/route";
import { DEMO_EMAIL_DEFAULT, DEMO_UPI, seedDemoAdmin, validateSeedInput, type SeedClient } from "@/lib/ops/seedDemoAdmin";
import { parseArgs, parseEnvFile, sslOptionFor } from "../../scripts/apply-migrations.mjs";
import { runSmoke } from "../../scripts/smoke-live.mjs";

describe("/api/health", () => {
  it("returns only status and timestamp, uncached", async () => {
    const res = GET(); const j = await res.json();
    expect(res.status).toBe(200); expect(Object.keys(j).sort()).toEqual(["status", "timestamp"]);
    expect(j.status).toBe("ok"); expect(Number.isNaN(Date.parse(j.timestamp))).toBe(false);
    expect(res.headers.get("cache-control")).toContain("no-store");
  });
  it("answers HEAD, and its source touches no env, database or secret", () => {
    expect(HEAD().status).toBe(200);
    const src = readFileSync("app/api/health/route.ts", "utf8").replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, "");
    expect(src).not.toMatch(/process\.env|supabase|adminDb|import /);
  });
  it("is answered by the proxy before host resolution (monitors may hit the origin by IP)", () => {
    const p = readFileSync("proxy.ts", "utf8");
    expect(p.indexOf('pathname === "/api/health"')).toBeGreaterThan(0);
    expect(p.indexOf('pathname === "/api/health"')).toBeLessThan(p.indexOf("decideHostRoute("));
  });
});

type Row = Record<string, unknown>;
function fakeDb(opts: { tenant?: boolean; ent?: boolean } = {}) {
  const st = { users: [] as { id: string; email: string; password?: string }[], members: new Map<string, Row>(), ent: { config: { keep: "me", upi_vpa: "old@upi" } as Row, enabled: true } as Row | null };
  const tenant = opts.tenant === false ? null : { id: "t-demo" };
  if (opts.ent === false) st.ent = null;
  const ok = <T,>(data: T) => Promise.resolve({ data, error: null });
  const db = {
    auth: { admin: {
      listUsers: () => ok({ users: st.users }),
      createUser: (a: { email: string; password: string }) => { const u = { id: `u${st.users.length + 1}`, email: a.email, password: a.password }; st.users.push(u); return ok({ user: { id: u.id } }); },
      updateUserById: (id: string, a: { password: string }) => { st.users.find((u) => u.id === id)!.password = a.password; return ok(null); },
    } },
    from: (table: string) => ({
      select: () => ({ eq: () => ({ eq: () => ({ maybeSingle: () => ok(table === "tenant_entitlements" ? st.ent : null) }), maybeSingle: () => ok(table === "tenants" ? tenant : null) }) }),
      upsert: (row: Row) => { st.members.set(`${row.tenant_id}/${row.user_id}`, row); return ok(null); },
      update: (row: Row) => ({ eq: () => ({ eq: () => { st.ent = { ...st.ent!, ...row }; return ok(null); } }) }),
    }),
  };
  return { db: db as unknown as SeedClient, st };
}

describe("seed-demo-admin", () => {
  const input = { email: DEMO_EMAIL_DEFAULT, password: "a-long-demo-pass-123" };
  it("creates the principal, links the membership and sets UPI, preserving other config", async () => {
    const { db, st } = fakeDb();
    const r = await seedDemoAdmin(db, input);
    expect(r.created).toBe(true); expect(st.users).toHaveLength(1);
    expect([...st.members.values()]).toEqual([{ tenant_id: "t-demo", user_id: "u1", role: "principal", status: "active" }]);
    expect(st.ent!.config).toEqual({ keep: "me", ...DEMO_UPI });
    expect(DEMO_UPI).toEqual({ upi_vpa: "demoschool@upi", payee_name: "Demo CBSE Academy" });
  });
  it("is idempotent: re-running updates the same user and changes the password, never duplicates", async () => {
    const { db, st } = fakeDb();
    await seedDemoAdmin(db, input);
    const again = await seedDemoAdmin(db, { ...input, password: "another-long-pass-456" });
    expect(again.created).toBe(false); expect(st.users).toHaveLength(1); expect(st.users[0]!.password).toBe("another-long-pass-456"); expect(st.members.size).toBe(1);
  });
  it("matches an existing account case-insensitively", async () => {
    const { db, st } = fakeDb(); st.users.push({ id: "old", email: "Principal@Demo-CBSE.dronaiq.in" });
    expect((await seedDemoAdmin(db, input)).userId).toBe("old"); expect(st.users).toHaveLength(1);
  });
  it("fails clearly when demo-cbse or its fee_recovery entitlement has not been provisioned", async () => {
    await expect(seedDemoAdmin(fakeDb({ tenant: false }).db, input)).rejects.toThrow(/npm run seed:demo/);
    await expect(seedDemoAdmin(fakeDb({ ent: false }).db, input)).rejects.toThrow(/fee_recovery/);
  });
  it("requires a real password from the environment and never defaults one", () => {
    expect(() => validateSeedInput({})).toThrow(/DEMO_ADMIN_PASSWORD/);
    expect(() => validateSeedInput({ DEMO_ADMIN_PASSWORD: "short" })).toThrow(/12/);
    expect(() => validateSeedInput({ DEMO_ADMIN_PASSWORD: "MyPassword12345" })).toThrow(/guessable/);
    expect(() => validateSeedInput({ DEMO_ADMIN_PASSWORD: "a-long-demo-pass-123", DEMO_ADMIN_EMAIL: "nope" })).toThrow(/email/);
    expect(validateSeedInput({ DEMO_ADMIN_PASSWORD: "a-long-demo-pass-123" }).email).toBe("principal@demo-cbse.dronaiq.in");
  });
  it("the script never prints the password", () => {
    const s = readFileSync("scripts/seed-demo-admin.ts", "utf8");
    expect(s).not.toMatch(/console\.\w+\([^)]*input\.password/);
  });
});

describe("migration runner helpers", () => {
  it("parses .env.local lines without leaking comments or quotes", () => {
    expect(parseEnvFile(`# c\nDATABASE_URL="postgres://u:p@h:5432/db"\nexport A=1 # note\nB='x y'\n\nbad line`)).toEqual({ DATABASE_URL: "postgres://u:p@h:5432/db", A: "1", B: "x y" });
  });
  it("parses flags strictly", () => {
    expect(parseArgs(["--baseline-through", "10", "--dry-run"])).toEqual({ status: false, dryRun: true, baselineThrough: 10 });
    expect(() => parseArgs(["--baseline-through", "x"])).toThrow(); expect(() => parseArgs(["--force"])).toThrow();
  });
  it("uses TLS for remote hosts and none for localhost", () => {
    expect(sslOptionFor("postgres://u:p@localhost:5432/d", {})).toBe(false);
    expect(sslOptionFor("postgres://u:p@db.x.supabase.co:5432/d", {})).toEqual({ rejectUnauthorized: false });
    expect(sslOptionFor("postgres://u:p@db.x.supabase.co:5432/d", { DATABASE_SSL: "disable" })).toBe(false);
  });
  it("never prints the connection string", () => {
    const s = readFileSync("scripts/apply-migrations.mjs", "utf8");
    expect(s).not.toMatch(/console\.\w+\([^)]*\burl\b(?!\.)/);
  });
});

describe("smoke-live", () => {
  const fake = (over: Record<string, { status: number; body?: string; location?: string }> = {}): typeof fetch => (async (u: string | URL | Request, init?: RequestInit) => {
    const url = new URL(String(u)); const key = `${init?.method ?? "GET"} ${url.host}${url.pathname}`;
    const table: Record<string, { status: number; body?: string; location?: string }> = {
      "GET dronaiq.in/": { status: 200, body: "<html>" }, "GET dronaiq.in/pricing": { status: 200, body: "x" }, "GET dronaiq.in/dpdp-readiness-check": { status: 200, body: "x" },
      "GET dronaiq.in/api/health": { status: 200, body: JSON.stringify({ status: "ok", timestamp: new Date().toISOString() }) },
      "GET demo-cbse.dronaiq.in/": { status: 200, body: "Drona Public School" }, "GET demo-cbse.dronaiq.in/mandatory-public-disclosure": { status: 200, body: "x" },
      "GET dronaiq.in/admin": { status: 307, location: "/admin/login" }, "GET dronaiq.in/demo": { status: 200, body: "Drona Public School" }, "GET dronaiq.in/login": { status: 200, body: "x" },
      "GET dronaiq.in/api/cron/daily": { status: 401 }, "GET dronaiq.in/api/cron/certificate-expiry": { status: 401 }, "GET dronaiq.in/api/cron/domain-events": { status: 401 },
      "POST dronaiq.in/api/webhooks/payments": { status: 401 }, "POST dronaiq.in/api/webhooks/whatsapp": { status: 401 }, ...over,
    };
    const r = table[key]; if (!r) throw new Error(`unexpected ${key}`);
    return new Response(r.body ?? null, { status: r.status, headers: r.location ? { location: r.location } : {} });
  }) as typeof fetch;
  const run = (over?: Parameters<typeof fake>[0]) => runSmoke({ platformUrl: "https://dronaiq.in", demoUrl: "https://demo-cbse.dronaiq.in", fetchImpl: fake(over) });
  it("passes a healthy deployment", async () => { const r = await run(); expect(r.length).toBeGreaterThanOrEqual(13); expect(r.filter((x) => !x.passed)).toEqual([]); });
  it("fails when a cron route is open, the admin is not redirected, or health leaks extra fields", async () => {
    expect((await run({ "GET dronaiq.in/api/cron/daily": { status: 200 } })).filter((x) => !x.passed).map((x) => x.name)).toContain("cron daily refuses anonymous");
    expect((await run({ "GET dronaiq.in/admin": { status: 200 } })).some((x) => !x.passed && x.name === "admin redirects to login")).toBe(true);
    expect((await run({ "GET dronaiq.in/admin": { status: 307, location: "https://evil.example/admin/login" } })).some((x) => !x.passed && x.name === "admin redirects to login")).toBe(true);
    expect((await run({ "GET dronaiq.in/api/health": { status: 200, body: JSON.stringify({ status: "ok", timestamp: new Date().toISOString(), env: "prod" }) } })).some((x) => !x.passed && x.name === "health")).toBe(true);
  });
  it("treats a network error as a failure, not a crash", async () => {
    const r = await runSmoke({ platformUrl: "https://dronaiq.in", demoUrl: "https://demo-cbse.dronaiq.in", fetchImpl: (async () => { throw new TypeError("fetch failed"); }) as typeof fetch });
    expect(r.every((x) => !x.passed)).toBe(true);
  });
});

describe("deployment kit consistency", () => {
  const guide = readFileSync("docs/DEPLOY_MILESWEB.md", "utf8");
  it("the guide documents every cron route that exists, with the bearer header and TRUSTED_PROXY_HOPS=1", () => {
    for (const r of ["/api/cron/daily", "/api/cron/certificate-expiry", "/api/cron/domain-events"]) expect(guide).toContain(r);
    expect(guide).toMatch(/Authorization: Bearer/); expect(guide).toContain("`TRUSTED_PROXY_HOPS` | `1`"); expect(guide).toContain("/iclock/cdata");
  });
  it("the guide lists every environment variable the code reads", () => {
    const code = ["lib", "core", "modules", "app"].flatMap((d) => readdirRec(d)).map((f) => readFileSync(f, "utf8")).join("\n");
    const used = [...new Set([...code.matchAll(/process\.env\.([A-Z][A-Z0-9_]+)/g)].map((m) => m[1]!))].filter((n) => n !== "NODE_ENV");
    for (const v of used) expect(guide, v).toContain(v);
  });
  it("only the web app's secrets are in the app; ops-only secrets are called out as PC-only", () => {
    expect(guide).toMatch(/`DATABASE_URL` and `DEMO_ADMIN_PASSWORD` live only in your PC/);
    expect(JSON.parse(readFileSync("package.json", "utf8")).scripts).toMatchObject({ "db:migrate": expect.any(String), "seed:demo:admin": expect.any(String), "smoke:live": expect.any(String) });
  });
});
function readdirRec(d: string): string[] {
  return readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? readdirRec(join(d, e.name)) : /\.tsx?$/.test(e.name) ? [join(d, e.name)] : []));
}
