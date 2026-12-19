import { describe, it, expect, vi, beforeEach } from "vitest";

const verifyPublic = vi.fn();
const settings = vi.hoisted(() => ({ current: {} as Record<string, unknown> }));
vi.mock("@/lib/tenant/store", () => ({ supabaseTenantStore: { findTenantBySlug: async (s: string) => (s === "demo" ? { id: "t1", name: "Demo School", status: "active" } : s === "gone" ? { id: "t2", name: "Gone", status: "suspended" } : null) } }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({ from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: settings.current }) }) }) }) }) }));
vi.mock("@/lib/modules/certificates/service", () => ({ createCertificatesService: () => ({ verifyPublic }) }));

const { GET } = await import("@/app/api/public-site/[tenantSlug]/certificate/[token]/route");
const call = (slug: string, token: string, ip = "9.9.9.9") =>
  GET(new Request("https://x/y", { headers: { "x-forwarded-for": ip } }), { params: Promise.resolve({ tenantSlug: slug, token }) });
const ISSUER = "iss_9fQ2xLmN4pRtVw8Z";
const good = { contract_version: "2.0", disclosure_mode: "minimal", valid: true, tamper_free: true, verification_status: "valid", school_name: "Demo School", certificate_type: "transfer_certificate", category: "student", serial_no: "TC/1", academic_year: "2026-27", is_duplicate_copy: false, issued_at: "2026-12-01T00:00:00Z", revoked_at: null, expires_at: null, superseded_by_serial: null, verified_at: "2026-12-19T00:00:00Z", issuer_ref: ISSUER };
const T = "DQ-AB12-CD34-EF56";

beforeEach(() => { verifyPublic.mockReset(); process.env.TRUSTED_PROXY_HOPS = "1"; settings.current = { public_certificate_details: false, certificate_issuer_ref: ISSUER }; });

describe("public certificate route", () => {
  it("valid answers are never cached and show no student or issuer reference", async () => {
    verifyPublic.mockResolvedValue(good);
    const res = await call("demo", T, "1.1.1.1");
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(res.headers.get("x-robots-tag")).toContain("noindex");
    expect(res.headers.get("x-ratelimit-scope")).toBe("process_local");   // never presented as distributed protection
    const body = await res.json();
    expect(body.result).toBe("valid");
    expect(JSON.stringify(body)).not.toMatch(/Asha|8-B|issuer|iss_/);
  });
  it("a bad token format and an unknown or suspended school never reach Module 25", async () => {
    expect((await call("demo", "not-a-code", "2.2.2.2")).status).toBe(404);
    expect((await call("nobody", T, "2.2.2.2")).status).toBe(404);
    expect((await call("gone", T, "2.2.2.2")).status).toBe(404);
    expect(verifyPublic).not.toHaveBeenCalled();
  });
  it("revoked is reported as revoked, not valid", async () => {
    verifyPublic.mockResolvedValue({ ...good, verification_status: "revoked", valid: false });
    const body = await (await call("demo", T, "3.3.3.3")).json();
    expect(body.result).toBe("revoked");
    expect(body.recipient_name).toBeUndefined();
  });
  it("without an issuer binding the answer is 503 pending and Module 25 is never asked", async () => {
    settings.current = { public_certificate_details: false, certificate_issuer_ref: null };
    verifyPublic.mockResolvedValue(good);
    const res = await call("demo", T, "8.8.8.8");
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ result: "unavailable", reason: "issuer_not_bound" });
    expect(verifyPublic).not.toHaveBeenCalled();
  });
  it("the current Module 25 answer (legacy shape, no issuer reference) cannot be vouched for", async () => {
    verifyPublic.mockResolvedValue({ valid: true, tamper_free: true, status: "issued", school_name: "Demo School", certificate_type: "transfer_certificate", serial_no: "TC/1", recipient_name: "Asha", class_label: "8-B" });
    const res = await call("demo", T, "8.8.4.4");
    expect(res.status).toBe(503);
    expect(JSON.stringify(await res.json())).not.toMatch(/Asha|8-B/);
  });
  it("an answer from another school's issuer is invalid", async () => {
    verifyPublic.mockResolvedValue({ ...good, issuer_ref: "iss_SomeoneElse00000" });
    expect((await (await call("demo", T, "8.4.4.8")).json()).result).toBe("invalid");
  });
  it("service failure is 503 and never valid", async () => {
    verifyPublic.mockRejectedValue(new Error("db down"));
    const res = await call("demo", T, "4.4.4.4");
    expect(res.status).toBe(503);
    expect((await res.json()).result).toBe("unavailable");
  });
  it("rate limits repeated requests from one address, and not other addresses", async () => {
    verifyPublic.mockResolvedValue(good);
    const codes: number[] = [];
    for (let i = 0; i < 22; i++) codes.push((await call("demo", T, "5.5.5.5")).status);
    expect(codes.slice(0, 20).every((c) => c === 200)).toBe(true);
    expect(codes[20]).toBe(429);
    expect((await call("demo", T, "6.6.6.6")).status).toBe(200);
  });
  it("never writes the token to the console", async () => {
    const spies = [vi.spyOn(console, "log"), vi.spyOn(console, "error"), vi.spyOn(console, "warn")];
    verifyPublic.mockRejectedValue(new Error("boom"));
    await call("demo", T, "7.7.7.7");
    for (const s of spies) expect(JSON.stringify(s.mock.calls)).not.toContain(T);
  });
});
