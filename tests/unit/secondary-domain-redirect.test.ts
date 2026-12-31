import { describe, it, expect } from "vitest";
import { decideHostRoute } from "@/lib/tenant/routing";
import { decideHost, type ResolvedDomain } from "@/lib/modules/site-domains/canonical";
import type { TenantContext } from "@/lib/tenant/types";
import { readFileSync } from "node:fs";

const ctx = (slug: string, status: "active" | "suspended" = "active"): TenantContext => ({
  tenant: { id: `id-${slug}`, slug, customDomain: null, institutionType: "k12_school", board: "CBSE", name: slug, city: null, state: null, studentBand: null, status, themeId: "royal-oxford", brandConfig: {} },
  themeId: "royal-oxford", entitlements: {},
} as unknown as TenantContext);

// What the database says (site_domain_resolve returns only ACTIVE domains of non-suspended schools).
const db: Record<string, ResolvedDomain> = {
  "alpha.in": { slug: "alpha", hostname: "alpha.in", primary_hostname: "www.alpha.in", is_primary: false },
  "loop-a.in": { slug: "alpha", hostname: "loop-a.in", primary_hostname: "loop-b.in", is_primary: false },
  "cross.in": { slug: "alpha", hostname: "cross.in", primary_hostname: "www.beta.in", is_primary: false },
  "toplatform.in": { slug: "alpha", hostname: "toplatform.in", primary_hostname: "app.dronaiq.in", is_primary: false },
  "self.in": { slug: "alpha", hostname: "self.in", primary_hostname: "self.in", is_primary: false },
  "evil.in": { slug: "alpha", hostname: "evil.in", primary_hostname: "evil.example/x@y", is_primary: false },
};
// Primary custom domains are resolved by the existing store (verified, tenant active).
const primaries: Record<string, TenantContext> = { "www.alpha.in": ctx("alpha"), "www.beta.in": ctx("beta"), "loop-b.in": ctx("alpha") };
const base = { resolve: async (h: string) => primaries[h] ?? null, platformRoot: "dronaiq.in", pathAndQuery: "/admissions?utm=x" };
const withDb = (rows = db) => ({ ...base, secondary: async (h: string) => rows[h] ?? null });

describe("secondary domain redirect", () => {
  it("redirects an active secondary domain to the database's primary, keeping path and query", async () => {
    expect(await decideHostRoute("alpha.in", withDb())).toEqual({ kind: "redirect", to: "https://www.alpha.in/admissions?utm=x" });
  });
  it("takes the destination from the database, not from the Host or forwarded values", async () => {
    // Host header carries the lookup key only; a forged forwarded host plays no part (it is never read here).
    const seen: string[] = [];
    const r = await decideHostRoute("ALPHA.in:443", { ...base, secondary: async (h) => { seen.push(h); return db[h] ?? null; } });
    expect(seen).toEqual(["alpha.in"]);
    expect(r).toEqual({ kind: "redirect", to: "https://www.alpha.in/admissions?utm=x" });
  });
  it("does not serve or redirect names the database does not return (unverified, suspended, expired, removed, unknown)", async () => {
    expect((await decideHostRoute("unverified.in", withDb())).kind).toBe("not_found");
    expect((await decideHostRoute("alpha.in", withDb({}))).kind).toBe("not_found");
  });
  it("a failing lookup fails closed", async () => {
    expect((await decideHostRoute("alpha.in", { ...base, secondary: async () => { throw new Error("db"); } })).kind).toBe("not_found");
  });
  it("without a lookup, secondary domains are not served", async () => expect((await decideHostRoute("alpha.in", base)).kind).toBe("not_found"));
  it("never redirects to a primary that does not itself serve the school (loop and dead-end guard)", async () => {
    expect((await decideHostRoute("loop-a.in", withDb({ ...db, "loop-b.in": { slug: "alpha", hostname: "loop-b.in", primary_hostname: "loop-a.in", is_primary: false } }))).kind).toBe("redirect"); // loop-b serves as a primary, so no loop: it resolves
    expect((await decideHostRoute("loop-b.in", base)).kind).toBe("tenant");
    expect((await decideHostRoute("self.in", withDb())).kind).toBe("not_found");
  });
  it("never redirects across schools", async () => expect((await decideHostRoute("cross.in", withDb())).kind).toBe("not_found"));
  it("never redirects to a platform host or an unsafe host", async () => {
    expect((await decideHostRoute("toplatform.in", withDb())).kind).toBe("not_found");
    expect((await decideHostRoute("evil.in", withDb())).kind).toBe("not_found");
  });
  it("a suspended school's primary is not a redirect target", async () => {
    const r = await decideHostRoute("alpha.in", { ...withDb(), resolve: async (h) => (h === "www.alpha.in" ? ctx("alpha", "suspended") : null) });
    expect(r.kind).toBe("not_found");
  });
  it("keeps existing primary-domain and platform routing", async () => {
    expect((await decideHostRoute("www.alpha.in", withDb())).kind).toBe("tenant");
    expect((await decideHostRoute("dronaiq.in", withDb())).kind).toBe("platform");
    expect((await decideHostRoute("x.dronaiq.in", { ...withDb(), resolve: async () => ctx("x") })).kind).toBe("tenant");
    expect((await decideHostRoute("gone.dronaiq.in", { ...withDb(), resolve: async () => ctx("gone", "suspended") })).kind).toBe("not_found");
  });
  it("path handling cannot open a redirect", () => {
    const row = db["alpha.in"]!;
    expect(decideHost(row, "//evil.example", "alpha.in")).toEqual({ action: "redirect", to: "https://www.alpha.in/" });
    expect(decideHost(row, "/\\evil.example", "alpha.in")).toEqual({ action: "redirect", to: "https://www.alpha.in/" });
    expect(decideHost(row, "/a", "other.in")).toEqual({ action: "unknown" });
  });
  it("proxy.ts wires the database lookup and the redirect", () => {
    const p = readFileSync("proxy.ts", "utf8");
    expect(p).toContain("secondary: lookupActiveDomain");
    expect(p).toContain('route.kind === "redirect"');
    expect(p.indexOf('pathname === "/api/health"')).toBeLessThan(p.indexOf("decideHostRoute("));
  });
});
