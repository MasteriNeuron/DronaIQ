import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { createRateLimiter, getClientIp, MemoryRateLimitStore } from "@/lib/security/rateLimiter";
import { isSafeInternalPath, safeRedirectTarget } from "@/lib/security/safePath";
import { buildCsp } from "@/lib/security/csp";
import { createTenantResolver, normalizeHost, parseTenantHost } from "@/lib/tenant/resolver";
import { debitWallet, InsufficientBalanceError } from "@/lib/wallet/wallet";
import type { TenantRecord, TenantStore } from "@/lib/tenant/types";

const h = (o: Record<string, string>) => ({ get: (k: string) => o[k.toLowerCase()] ?? null });

describe("isSafeInternalPath", () => {
  it.each(["/", "/dashboard", "/a/b?x=1#y"])("accepts %s", (p) => expect(isSafeInternalPath(p)).toBe(true));
  it.each([
    "//evil.com", "/\\evil.com", "https://evil.com", "javascript:alert(1)", "evil.com", "",
    "/%2F/evil.com", "/%5Cevil.com", "/%252F%252Fevil.com", "/a\nb", "/\t/evil.com", " //evil.com", "/%zz",
  ])("rejects %j", (p) => expect(isSafeInternalPath(p)).toBe(false));
  it("rejects non-strings and falls back", () => {
    expect(isSafeInternalPath(null)).toBe(false);
    expect(safeRedirectTarget("//evil.com", "/home")).toBe("/home");
  });
});

describe("getClientIp", () => {
  it("ignores XFF when no hops are trusted", () => {
    expect(getClientIp(h({ "x-forwarded-for": "1.2.3.4" }), { trustedProxyHops: 0, trustCloudflareIp: false })).toBe("unknown");
  });
  it("takes the Nth entry from the right, defeating spoofed leading entries", () => {
    const hdr = h({ "x-forwarded-for": "6.6.6.6, 203.0.113.9, 10.0.0.1" });
    expect(getClientIp(hdr, { trustedProxyHops: 1, trustCloudflareIp: false })).toBe("10.0.0.1");
    expect(getClientIp(hdr, { trustedProxyHops: 2, trustCloudflareIp: false })).toBe("203.0.113.9");
  });
  it("fails closed on too few hops or garbage", () => {
    expect(getClientIp(h({ "x-forwarded-for": "1.1.1.1" }), { trustedProxyHops: 3, trustCloudflareIp: false })).toBe("unknown");
    expect(getClientIp(h({ "x-forwarded-for": "not-an-ip" }), { trustedProxyHops: 1, trustCloudflareIp: false })).toBe("unknown");
  });
  it("uses CF-Connecting-IP only when Cloudflare is trusted", () => {
    const hdr = h({ "cf-connecting-ip": "198.51.100.7", "x-forwarded-for": "9.9.9.9" });
    expect(getClientIp(hdr, { trustedProxyHops: 1, trustCloudflareIp: true })).toBe("198.51.100.7");
    expect(getClientIp(hdr, { trustedProxyHops: 0, trustCloudflareIp: false })).toBe("unknown");
  });
});

describe("rate limiter", () => {
  it("blocks after the limit and resets after the window", () => {
    let t = 0;
    const rl = createRateLimiter({ limit: 2, windowMs: 1000, now: () => t });
    expect(rl.check("k").allowed).toBe(true);
    expect(rl.check("k").allowed).toBe(true);
    const blocked = rl.check("k");
    expect(blocked.allowed).toBe(false);
    expect(blocked.retryAfterSeconds).toBeGreaterThanOrEqual(1);
    expect(rl.check("other").allowed).toBe(true);
    t = 1001;
    expect(rl.check("k").allowed).toBe(true);
  });
  it("keeps memory bounded", () => {
    const store = new MemoryRateLimitStore(10);
    for (let i = 0; i < 100; i++) store.hit(`k${i}`, 60_000, 0);
    expect((store as unknown as { entries: Map<string, unknown> }).entries.size).toBeLessThanOrEqual(10);
  });
});

describe("CSP", () => {
  it("allows the school storage host for images and uploads only when configured, https only, and nothing else", () => {
    expect(buildCsp("n")).not.toContain("backblazeb2");
    const csp = buildCsp("n", { mediaEndpoint: "https://s3.us-west-004.backblazeb2.com" });
    expect(csp).toMatch(/img-src [^;]*https:\/\/s3\.us-west-004\.backblazeb2\.com/);
    expect(csp).toMatch(/connect-src [^;]*https:\/\/s3\.us-west-004\.backblazeb2\.com/);
    expect(csp).not.toMatch(/(script|default|style)-src [^;]*backblazeb2/);
    for (const bad of ["http://s3.example.com", "not a url", "javascript:alert(1)"]) expect(buildCsp("n", { mediaEndpoint: bad })).not.toContain(bad.replace(/^https?:\/\//, "s3.example"));
    expect(buildCsp("n", { mediaEndpoint: "http://s3.example.com" })).not.toContain("s3.example.com");
  });
  it("lets only this site's own service worker run (push alerts)", () => {
    expect(buildCsp("n")).toMatch(/worker-src 'self'(;|$)/);
    expect(buildCsp("n")).not.toMatch(/worker-src [^;]*https?:/);
  });
  it("is nonce-based with no unsafe-inline/eval in production", () => {
    const csp = buildCsp("abc123");
    expect(csp).toContain("'nonce-abc123'");
    expect(csp).toContain("object-src 'none'");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).not.toMatch(/unsafe-(inline|eval)/);
  });
});

describe("tenant resolver", () => {
  const rec = (slug: string, domain: string | null = null): TenantRecord => ({
    id: `id-${slug}`, slug, customDomain: domain, institutionType: "k12_school", board: "CBSE", name: slug,
    city: null, state: null, studentBand: null, status: "active", themeId: "linear-slate", brandConfig: {},
  });
  const mk = () => {
    let calls = 0;
    const store: TenantStore = {
      findTenantBySlug: async (s) => { calls++; return s === "abcschool" ? rec("abcschool") : null; },
      findTenantByCustomDomain: async (d) => { calls++; return d === "abcschool.edu.in" ? rec("abcschool", d) : null; },
      findTenantById: async () => null,
      listEntitlements: async () => [{ pluginKey: "website_core", enabled: true, planTier: "pro", config: {}, validUntil: null }],
    };
    return { store, calls: () => calls };
  };

  it("normalizes and validates hosts", () => {
    expect(normalizeHost("AbcSchool.DronaIQ.in:443")).toBe("abcschool.dronaiq.in");
    expect(normalizeHost("evil.com/../x")).toBeNull();
    expect(normalizeHost("a b")).toBeNull();
    expect(normalizeHost(null)).toBeNull();
  });
  it("maps platform subdomains to slugs and other hosts to custom domains", () => {
    expect(parseTenantHost("abcschool.dronaiq.in")).toEqual({ kind: "slug", slug: "abcschool" });
    expect(parseTenantHost("abcschool.edu.in")).toEqual({ kind: "custom_domain", domain: "abcschool.edu.in" });
    expect(parseTenantHost("dronaiq.in")).toEqual({ kind: "none" });
    expect(parseTenantHost("www.dronaiq.in")).toEqual({ kind: "none" });
    expect(parseTenantHost("a.b.dronaiq.in")).toEqual({ kind: "none" });
  });
  it("resolves both host styles to a context with entitlements and theme, and caches", async () => {
    const { store, calls } = mk();
    const r = createTenantResolver({ store, platformRoot: "dronaiq.in" });
    const a = await r.resolve("abcschool.dronaiq.in");
    const b = await r.resolve("abcschool.edu.in");
    expect(a?.tenant.slug).toBe("abcschool");
    expect(a?.themeId).toBe("linear-slate");
    expect(a?.entitlements.website_core?.enabled).toBe(true);
    expect(b?.tenant.id).toBe(a?.tenant.id);
    await r.resolve("abcschool.dronaiq.in");
    expect(calls()).toBe(2);
  });
  it("returns null for unknown hosts and caches the miss briefly", async () => {
    let t = 0;
    const { store, calls } = mk();
    const r = createTenantResolver({ store, now: () => t, negativeTtlMs: 100 });
    expect(await r.resolve("nobody.dronaiq.in")).toBeNull();
    expect(await r.resolve("nobody.dronaiq.in")).toBeNull();
    expect(calls()).toBe(1);
    t = 101;
    await r.resolve("nobody.dronaiq.in");
    expect(calls()).toBe(2);
  });
});

describe("wallet wrapper", () => {
  const client = (error: { code?: string; message: string } | null, data: unknown = null) => ({ rpc: async () => ({ data, error }) });
  const change = { tenantId: "t", walletType: "whatsapp_credits" as const, amount: 5, reason: "r", idempotencyKey: "k" };
  it("maps P0402 to InsufficientBalanceError", async () => {
    await expect(debitWallet(client({ code: "P0402", message: "insufficient balance" }), change)).rejects.toBeInstanceOf(InsufficientBalanceError);
  });
  it("rejects invalid amounts before calling the database", async () => {
    await expect(debitWallet(client(null), { ...change, amount: 0 })).rejects.toThrow(RangeError);
    await expect(debitWallet(client(null), { ...change, amount: 1.5 })).rejects.toThrow(RangeError);
  });
  it("parses a successful result", async () => {
    const res = await debitWallet(client(null, [{ ledger_id: "l1", balance_after: "95", replayed: false }]), change);
    expect(res).toEqual({ ledgerId: "l1", balanceAfter: 95, replayed: false });
  });
});

describe("source guards", () => {
  const walk = (d: string): string[] => readdirSync(d).flatMap((n) => {
    if (["node_modules", ".next", "tests", ".git"].includes(n)) return [];
    const p = join(d, n);
    return statSync(p).isDirectory() ? walk(p) : /\.(ts|tsx)$/.test(n) ? [p] : [];
  });
  const src = walk(process.cwd());

  it("never calls supabase.auth.getSession()", () => {
    for (const f of src) expect(readFileSync(f, "utf8").replace(/\/\/.*$|\/\*[\s\S]*?\*\//gm, ""), f).not.toMatch(/getSession\s*\(/);
  });
  it("only server-only modules import the service-role client", () => {
    for (const f of src) {
      const text = readFileSync(f, "utf8");
      if (/SUPABASE_SERVICE_ROLE_KEY/.test(text) && !f.endsWith("admin.ts") && !/[\\/]scripts[\\/]/.test(f)) throw new Error(`${f} reads the service key`);
      if (/"use client"/.test(text)) expect(text, f).not.toMatch(/supabase\/admin|SERVICE_ROLE/);
    }
  });
});

describe("CSP lets next/image work in production", () => {
  it("allows exactly next/image's inline styles by hash, nothing broader", async () => {
    const { NEXT_IMAGE_STYLE_HASHES } = await import("@/lib/security/csp");
    const csp = buildCsp("n");
    expect(csp).toContain("style-src-attr 'unsafe-hashes'");
    for (const h of NEXT_IMAGE_STYLE_HASHES) expect(csp).toContain(h);
    expect(csp).not.toMatch(/unsafe-inline/);
    expect(buildCsp("n", { isDev: true })).not.toContain("style-src-attr");
  });
});
