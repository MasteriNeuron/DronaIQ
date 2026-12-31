import { describe, it, expect } from "vitest";
import { createSiteDomainsService, verificationName, verificationValue } from "@/lib/modules/site-domains/service";
import { decideHost } from "@/lib/modules/site-domains/canonical";
import { unavailableTls, type DnsPort, type TlsPort } from "@/lib/modules/site-domains/ports";
import { buildSiteEventHandlers } from "@/lib/modules/site-publishing/events";
import type { Rpc } from "@/lib/db/rpc";

type Call = { fn: string; args: Record<string, unknown> };
function fakeDb(due: unknown[]) {
  const calls: Call[] = [];
  const db = { rpc: async (fn: string, args: Record<string, unknown>) => { calls.push({ fn, args }); return { data: fn === "site_domain_claim_due" ? due : fn === "site_domain_expire_pending" ? 0 : "x", error: null }; } } as unknown as Rpc;
  return { db, calls };
}
const row = (status: string) => ({ tenant_id: "t", id: "d1", hostname: "www.school.example.in", status, verification_token: "tok" });
const dns = (txt: string[] | null, routes: boolean | null): DnsPort => ({ txt: async () => txt, routesToPlatform: async () => routes });
const tlsOk: TlsPort = { status: async () => ({ state: "issued", expiresAt: "2027-03-01T00:00:00Z" }) };
const applied = (calls: Call[]) => calls.find((c) => c.fn === "site_domain_apply_check")!.args;

describe("domain checks", () => {
  it("proves ownership only with the exact record for this token", async () => {
    const f = fakeDb([row("pending_verification")]);
    await createSiteDomainsService(f.db, { dns: dns([verificationValue("tok")], null), tls: unavailableTls }).runChecks();
    expect(applied(f.calls)).toMatchObject({ p_ownership: true, p_routing: null, p_tls: null });
    const g = fakeDb([row("pending_verification")]);
    await createSiteDomainsService(g.db, { dns: dns([verificationValue("other")], null), tls: unavailableTls }).runChecks();
    expect(applied(g.calls)).toMatchObject({ p_ownership: false, p_error: "txt_mismatch" });
    const h = fakeDb([row("pending_verification")]);
    await createSiteDomainsService(h.db, { dns: dns([], null), tls: unavailableTls }).runChecks();
    expect(applied(h.calls)).toMatchObject({ p_ownership: false, p_error: "txt_missing" });
  });
  it("a DNS outage is not a failed ownership proof", async () => {
    const f = fakeDb([row("active")]);
    await createSiteDomainsService(f.db, { dns: dns(null, null), tls: tlsOk }).runChecks();
    expect(applied(f.calls)).toMatchObject({ p_ownership: null, p_routing: null, p_error: "dns_error" });
  });
  it("fails closed without a certificate provider", async () => {
    const f = fakeDb([row("tls_pending")]);
    await createSiteDomainsService(f.db, { dns: dns(null, true), tls: unavailableTls }).runChecks();
    expect(applied(f.calls)).toMatchObject({ p_routing: true, p_tls: "unavailable", p_error: "tls_provider_unavailable" });
  });
  it("passes an issued certificate with its expiry", async () => {
    const f = fakeDb([row("tls_pending")]);
    await createSiteDomainsService(f.db, { dns: dns(null, true), tls: tlsOk }).runChecks();
    expect(applied(f.calls)).toMatchObject({ p_tls: "issued", p_tls_expires: "2027-03-01T00:00:00Z" });
  });
  it("one failing domain does not stop the rest", async () => {
    const calls: Call[] = []; let n = 0;
    const db = { rpc: async (fn: string, args: Record<string, unknown>) => { calls.push({ fn, args }); if (fn === "site_domain_apply_check" && n++ === 0) return { data: null, error: { message: "boom" } }; return { data: fn === "site_domain_claim_due" ? [row("verified"), { ...row("verified"), id: "d2" }] : 0, error: null }; } } as unknown as Rpc;
    const r = await createSiteDomainsService(db, { dns: dns(null, true), tls: unavailableTls }).runChecks();
    expect(r).toMatchObject({ checked: 1, errors: 1 });
  });
  it("uses the documented record name", () => expect(verificationName("a.b.in")).toBe("_dronaiq-verify.a.b.in"));
});

describe("canonical host decision", () => {
  const r = { slug: "s", hostname: "alpha.in", primary_hostname: "www.alpha.in", is_primary: false };
  it("redirects an extra address to the main one, keeping the path", () => expect(decideHost(r, "/about")).toEqual({ action: "redirect", to: "https://www.alpha.in/about" }));
  it("never redirects to another site through a crafted path", () => expect(decideHost(r, "//evil.example")).toEqual({ action: "redirect", to: "https://www.alpha.in/" }));
  it("serves the main address and ignores unknown hosts", () => {
    expect(decideHost({ ...r, hostname: "www.alpha.in", is_primary: true }, "/")).toEqual({ action: "serve", slug: "s" });
    expect(decideHost(null, "/")).toEqual({ action: "unknown" });
  });
});

describe("domain status event", () => {
  it("refreshes home, sitemap and robots, and rethrows cache failures for retry", async () => {
    const seen: unknown[] = [];
    const h = buildSiteEventHandlers({ invalidate: async (t) => { seen.push(t); } }, async () => "slug")["website.domain.status_changed"]!;
    await h({ tenant_id: "t", payload: {} } as never);
    expect(seen[0]).toMatchObject({ slug: "slug", pageSlug: "", extraPaths: ["robots.txt"] });
    const bad = buildSiteEventHandlers({ invalidate: async () => { throw new Error("down"); } }, async () => "slug")["website.domain.status_changed"]!;
    await expect(bad({ tenant_id: "t", payload: {} } as never)).rejects.toThrow("down");
  });
});
