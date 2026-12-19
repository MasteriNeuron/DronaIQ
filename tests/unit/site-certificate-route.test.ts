import { describe, it, expect, vi, beforeEach } from "vitest";

const verifyPublic = vi.fn();
vi.mock("@/lib/tenant/store", () => ({ supabaseTenantStore: { findTenantBySlug: async (s: string) => (s === "demo" ? { id: "t1", name: "Demo School", status: "active" } : s === "gone" ? { id: "t2", name: "Gone", status: "suspended" } : null) } }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({ from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { public_certificate_details: false } }) }) }) }) }) }));
vi.mock("@/lib/modules/certificates/service", () => ({ createCertificatesService: () => ({ verifyPublic }) }));

const { GET } = await import("@/app/api/public-site/[tenantSlug]/certificate/[token]/route");
const call = (slug: string, token: string, ip = "9.9.9.9") =>
  GET(new Request("https://x/y", { headers: { "x-forwarded-for": ip } }), { params: Promise.resolve({ tenantSlug: slug, token }) });
const good = { valid: true, tamper_free: true, status: "issued", school_name: "Demo School", certificate_type: "transfer_certificate", serial_no: "TC/1", recipient_name: "Asha", class_label: "8-B", academic_year: "2026-27", issued_at: "2026-12-01T00:00:00Z", revoked_at: null };
const T = "DQ-AB12-CD34-EF56";

beforeEach(() => { verifyPublic.mockReset(); process.env.TRUSTED_PROXY_HOPS = "1"; });

describe("public certificate route", () => {
  it("valid answers are never cached and hide the student by default", async () => {
    verifyPublic.mockResolvedValue(good);
    const res = await call("demo", T, "1.1.1.1");
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(res.headers.get("x-robots-tag")).toContain("noindex");
    const body = await res.json();
    expect(body.result).toBe("valid");
    expect(JSON.stringify(body)).not.toMatch(/Asha|8-B/);
  });
  it("a bad token format and an unknown or suspended school never reach Module 25", async () => {
    expect((await call("demo", "not-a-code", "2.2.2.2")).status).toBe(404);
    expect((await call("nobody", T, "2.2.2.2")).status).toBe(404);
    expect((await call("gone", T, "2.2.2.2")).status).toBe(404);
    expect(verifyPublic).not.toHaveBeenCalled();
  });
  it("revoked is reported as revoked, not valid", async () => {
    verifyPublic.mockResolvedValue({ ...good, status: "revoked", valid: false });
    const body = await (await call("demo", T, "3.3.3.3")).json();
    expect(body.result).toBe("revoked");
    expect(body.recipient_name).toBeUndefined();
  });
  it("service failure is 503 and never valid", async () => {
    verifyPublic.mockRejectedValue(new Error("db down"));
    const res = await call("demo", T, "4.4.4.4");
    expect(res.status).toBe(503);
    expect((await res.json()).result).toBe("unavailable");
  });
  it("rate limits repeated requests from one address, and not other addresses", async () => {
    verifyPublic.mockResolvedValue({ ...good, status: "issued" });
    const codes: number[] = [];
    for (let i = 0; i < 22; i++) codes.push((await call("demo", T, "5.5.5.5")).status);
    expect(codes.slice(0, 20).every((c) => c === 200)).toBe(true);
    expect(codes[20]).toBe(429);
    expect((await call("demo", T, "6.6.6.6")).status).toBe(200);
  });
  it("never writes the token to the console", async () => {
    const spy = vi.spyOn(console, "log"); const err = vi.spyOn(console, "error"); const warn = vi.spyOn(console, "warn");
    verifyPublic.mockRejectedValue(new Error("boom"));
    await call("demo", T, "7.7.7.7");
    for (const s of [spy, err, warn]) expect(JSON.stringify(s.mock.calls)).not.toContain(T);
  });
});
