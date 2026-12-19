import { describe, it, expect, vi } from "vitest";
import { MAX_SITEMAP_URLS, renderSitemapXml, safeSitePath, schoolOrigin, selectSitemapEntries } from "@/lib/modules/site-publishing/sitemap";
import { checkCertificate, httpAuthority, serviceAuthority, type AuthorityCertificate, type CertificateAuthority } from "@/lib/modules/site-publishing/certificate-verification";
import { buildSiteEventHandlers, createPublicCache } from "@/lib/modules/site-publishing/events";
import { ApiError } from "@/lib/api/errors";
import type { DomainEventRow } from "@/core/events/processor";

describe("sitemap paths and XML", () => {
  it("accepts clean paths and encodes segments", () => {
    expect(safeSitePath("/")).toBe("/");
    expect(safeSitePath("/about-us")).toBe("/about-us");
    expect(safeSitePath("/circulars/winter-break-9f3a1c")).toBe("/circulars/winter-break-9f3a1c");
  });
  it.each(["", "about", "/about/", "/../etc", "/a//b", "/a b", "/a?x=1", "/a#f", "/<script>", "/ABOUT", "/%2e%2e", "/a\u0000"])("rejects %j", (p) => expect(safeSitePath(p)).toBeNull());
  it("escapes XML and uses only the given origin", () => {
    const xml = renderSitemapXml("https://school.example", [{ path: "/a", lastmod: "2026-12-01" }, { path: "/b", lastmod: null }]);
    expect(xml).toContain("<loc>https://school.example/a</loc><lastmod>2026-12-01</lastmod>");
    expect(xml).toContain("<loc>https://school.example/b</loc></url>");
    expect(xml.startsWith('<?xml version="1.0" encoding="UTF-8"?>')).toBe(true);
  });
  it("refuses a malformed origin", () => {
    expect(() => renderSitemapXml("http://school.example", [])).toThrow();
    expect(() => renderSitemapXml("https://x.example/<", [])).toThrow();
  });
  it("drops circulars while their route does not exist, keeps them when it does", () => {
    const rows = [{ kind: "page", path: "/", lastmod: "2026-12-01T10:00:00Z" }, { kind: "circular", path: "/circulars/x-abc123", lastmod: null }];
    expect(selectSitemapEntries(rows).map((e) => e.path)).toEqual(["/"]);
    expect(selectSitemapEntries(rows, { circulars: true, disclosures: true }).map((e) => e.path)).toEqual(["/", "/circulars/x-abc123"]);
  });
  it("drops invalid and duplicate paths, keeps the newest known date, adds extra paths once", () => {
    const rows = [{ kind: "page", path: "/a", lastmod: null }, { kind: "page", path: "/a", lastmod: "2026-01-02" }, { kind: "page", path: "/../x", lastmod: null }, { kind: "disclosures", path: "/mandatory-public-disclosure", lastmod: "2026-03-04" }];
    expect(selectSitemapEntries(rows, undefined, ["/mandatory-public-disclosure"])).toEqual([{ path: "/a", lastmod: "2026-01-02" }, { path: "/mandatory-public-disclosure", lastmod: "2026-03-04" }]);
  });
  it("is bounded", () => {
    const rows = Array.from({ length: MAX_SITEMAP_URLS + 50 }, (_, i) => ({ kind: "page", path: `/p${i}`, lastmod: null }));
    expect(selectSitemapEntries(rows)).toHaveLength(MAX_SITEMAP_URLS);
  });
  it("never lists internal ids: rows carry only kind, path and date", () => {
    expect(Object.keys(selectSitemapEntries([{ kind: "page", path: "/a", lastmod: null }])[0]!).sort()).toEqual(["lastmod", "path"]);
  });
});

describe("canonical origin", () => {
  it("uses the verified custom domain only", () => {
    expect(schoolOrigin({ slug: "dps", custom_domain: "www.dps.example", verified: true }, "dronaiq.in")).toBe("https://www.dps.example");
    expect(schoolOrigin({ slug: "dps", custom_domain: "www.dps.example", verified: false }, "dronaiq.in")).not.toContain("dps.example");
    expect(schoolOrigin({ slug: "dps", custom_domain: null, verified: false }, "dronaiq.in")).toContain("dronaiq.in");
  });
});

const code = "DQ-AB12-CD34-EF56";
const cert = (o: Partial<AuthorityCertificate> = {}): AuthorityCertificate => ({
  valid: true, tamper_free: true, status: "issued", school_name: "Demo School", certificate_type: "transfer_certificate", serial_no: "TC/2026/0001",
  recipient_name: "Asha Verma", class_label: "Class 8-B", academic_year: "2026-27", is_duplicate_copy: false, issued_at: "2026-12-01T05:00:00Z", revoked_at: null, ...o,
});
const authority = (c: AuthorityCertificate | null): CertificateAuthority => ({ verify: async () => (c ? { found: true, certificate: c } : { found: false }) });
const run = (a: CertificateAuthority, extra: Partial<Parameters<typeof checkCertificate>[0]> = {}) =>
  checkCertificate({ authority: a, code, school: { name: "Demo School" }, showRecipient: false, ...extra });

describe("certificate verification adapter (Module 25 contract)", () => {
  it("valid: minimum fields only, no recipient by default", async () => {
    const r = await run(authority(cert()));
    expect(r).toEqual({ result: "valid", school_name: "Demo School", certificate_type: "transfer_certificate", serial_no: "TC/2026/0001", issued_on: "2026-12-01", duplicate_copy: false });
    expect(JSON.stringify(r)).not.toMatch(/Asha|Class 8|2026-27|uuid|dob|phone/i);
  });
  it("valid with the school's disclosure policy on adds the recipient and class", async () => {
    const r = await run(authority(cert()), { showRecipient: true });
    expect(r).toMatchObject({ result: "valid", recipient_name: "Asha Verma", class_label: "Class 8-B", academic_year: "2026-27" });
  });
  it.each([["revoked"], ["cancelled"], ["superseded"], ["expired"]])("%s is not valid and hides the recipient even when the policy is on", async (status) => {
    const r = await run(authority(cert({ status, valid: false })), { showRecipient: true });
    expect(r.result).toBe(status);
    expect(r.recipient_name).toBeUndefined();
  });
  it("an issued certificate past its own expiry date is expired", async () => {
    expect((await run(authority(cert({ expires_at: "2026-12-10T00:00:00Z" })), { now: new Date("2026-12-19T00:00:00Z") })).result).toBe("expired");
  });
  it("an unknown status or a failed tamper check fails closed", async () => {
    expect((await run(authority(cert({ status: "mystery" })))).result).toBe("invalid");
    expect((await run(authority(cert({ tamper_free: false })))).result).toBe("invalid");
    expect((await run(authority(cert({ valid: false })))).result).toBe("invalid");
  });
  it("invalid format never reaches the authority; unknown token is invalid with no details", async () => {
    const verify = vi.fn(async () => ({ found: false as const }));
    expect((await checkCertificate({ authority: { verify }, code: "nope", school: { name: "x" }, showRecipient: false })).result).toBe("invalid");
    expect(verify).not.toHaveBeenCalled();
    expect(await run(authority(null))).toEqual({ result: "invalid" });
  });
  it("another school's certificate is not vouched for", async () => {
    expect(await run(authority(cert({ school_name: "Other School" })))).toEqual({ result: "invalid" });
  });
  it("authority timeout and failure give unavailable, never valid", async () => {
    const hang: CertificateAuthority = { verify: () => new Promise(() => undefined) };
    expect((await run(hang, { timeoutMs: 20 })).result).toBe("unavailable");
    expect((await run({ verify: async () => { throw new Error("db down"); } })).result).toBe("unavailable");
  });
  it("the in-process adapter maps 404 to not found and other errors to unavailable", async () => {
    expect(await run(serviceAuthority(async () => { throw new ApiError(404, "not_found"); }))).toEqual({ result: "invalid" });
    expect((await run(serviceAuthority(async () => { throw new ApiError(500, "server_error"); }))).result).toBe("unavailable");
  });
  it("the http adapter speaks the versioned contract path and never caches", async () => {
    const f = vi.fn(async () => new Response(JSON.stringify(cert()), { status: 200 }));
    expect((await run(httpAuthority("https://m25.local/", f as never))).result).toBe("valid");
    expect((f.mock.calls[0] as unknown as [string])[0]).toBe(`https://m25.local/api/v1/verify/certificate/${code}`);
    expect((f.mock.calls[0] as unknown as [string, RequestInit])[1].cache).toBe("no-store");
    expect((await run(httpAuthority("https://m25.local", (async () => new Response("", { status: 404 })) as never))).result).toBe("invalid");
    expect((await run(httpAuthority("https://m25.local", (async () => new Response("", { status: 502 })) as never))).result).toBe("unavailable");
  });
});

describe("cache invalidation for circulars and disclosures", () => {
  const ev = (type: string, payload: Record<string, unknown>): DomainEventRow => ({ id: "e", tenant_id: "t", event_type: type, payload, attempts: 0 });
  it("a withdrawn circular refreshes its page, the list and the sitemap", async () => {
    const paths: string[] = [];
    const h = buildSiteEventHandlers(createPublicCache({ revalidatePath: (p) => paths.push(p), publicHosts: async () => [] }), async () => "demo");
    await h["website.circular.withdrawn"]!(ev("website.circular.withdrawn", { slug: "circulars", circular: "winter-1a2b3c" }));
    expect(paths).toEqual(expect.arrayContaining(["/sites/demo/circulars", "/sites/demo/circulars/winter-1a2b3c", "/sites/demo/sitemap.xml"]));
  });
  it("a disclosure change refreshes the disclosure page", async () => {
    const paths: string[] = [];
    const h = buildSiteEventHandlers(createPublicCache({ revalidatePath: (p) => paths.push(p), publicHosts: async () => [] }), async () => "demo");
    await h["website.disclosure.published"]!(ev("website.disclosure.published", { slug: "mandatory-public-disclosure" }));
    expect(paths).toContain("/sites/demo/mandatory-public-disclosure");
  });
  it("registers a consumer for every event the database emits", () => {
    const h = buildSiteEventHandlers({ invalidate: async () => undefined }, async () => "x");
    for (const t of ["website.page.published", "website.page.unpublished", "website.page.expired", "website.circular.published", "website.circular.withdrawn", "website.disclosure.published", "website.disclosure.withdrawn"]) expect(h[t], t).toBeTypeOf("function");
  });
});
