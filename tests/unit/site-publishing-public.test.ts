import { describe, it, expect, vi } from "vitest";
import { MAX_SITEMAP_URLS, renderSitemapXml, safeSitePath, schoolOrigin, selectSitemapEntries } from "@/lib/modules/site-publishing/sitemap";
import { checkCertificate, httpAuthority, serviceAuthority, type AuthorityCertificate, type CertificateAuthority } from "@/lib/modules/site-publishing/certificate-verification";
import { buildSiteEventHandlers, createPublicCache } from "@/lib/modules/site-publishing/events";
import { ApiError } from "@/lib/api/errors";
import { canonicalOrigin } from "@/lib/seo/site";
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
  it("the shared builder trusts a custom domain only when the tenant record says it is verified (page canonical, robots and sitemap alike)", () => {
    expect(canonicalOrigin({ slug: "dps", customDomain: "www.dps.example", customDomainVerified: true }, "dronaiq.in")).toBe("https://www.dps.example");
    expect(canonicalOrigin({ slug: "dps", customDomain: "www.dps.example", customDomainVerified: false }, "dronaiq.in")).not.toContain("dps.example");
    expect(canonicalOrigin({ slug: "dps", customDomain: "www.dps.example" }, "dronaiq.in")).not.toContain("dps.example");   // unknown means untrusted
  });
  it("sitemap and page canonical give the same origin for the same school", () => {
    const t = { slug: "dps", customDomain: "www.dps.example", customDomainVerified: false };
    expect(schoolOrigin({ slug: t.slug, custom_domain: t.customDomain, verified: t.customDomainVerified }, "dronaiq.in")).toBe(canonicalOrigin(t, "dronaiq.in"));
  });
});

const LEGACY = "DQ-AB12-CD34-EF56";
const V2 = "DQT_" + "A".repeat(43);
const ISSUER = "iss_9fQ2xLmN4pRtVw8Z";
const cert = (o: Record<string, unknown> = {}): AuthorityCertificate => ({
  contract_version: "2.0", disclosure_mode: "minimal", valid: true, tamper_free: true, verification_status: "valid", school_name: "Demo School",
  certificate_type: "transfer_certificate", category: "student", serial_no: "TC/2026/0001", academic_year: "2026-27", is_duplicate_copy: false,
  issued_at: "2026-12-01T05:00:00Z", revoked_at: null, expires_at: null, superseded_by_serial: null, verified_at: "2026-12-19T00:00:00Z", issuer_ref: ISSUER, ...o,
}) as AuthorityCertificate;
const authority = (c: AuthorityCertificate | null): CertificateAuthority => ({ verify: async () => (c ? { found: true, certificate: c } : { found: false }) });
const run = (a: CertificateAuthority, extra: Partial<Parameters<typeof checkCertificate>[0]> = {}) =>
  checkCertificate({ authority: a, token: V2, expectedIssuerRef: ISSUER, showRecipient: false, ...extra });

describe("certificate verification adapter (Module 25 contract v2.0)", () => {
  it("valid: minimum fields only", async () => {
    const r = await run(authority(cert()));
    expect(r).toEqual({ result: "valid", school_name: "Demo School", certificate_type: "transfer_certificate", serial_no: "TC/2026/0001", issued_on: "2026-12-01", duplicate_copy: false });
  });
  it("accepts a legacy code as well as a v2 token", async () => {
    expect((await run(authority(cert()), { token: LEGACY })).result).toBe("valid");
  });
  it("names the student only when BOTH the authority's policy and the school's setting allow it", async () => {
    const named = cert({ disclosure_mode: "named_with_basis", recipient_name: "Asha Verma", class_label: "8-B" });
    expect(await run(authority(named), { showRecipient: true })).toMatchObject({ result: "valid", recipient_name: "Asha Verma", class_label: "8-B" });
    expect((await run(authority(named), { showRecipient: false })).recipient_name).toBeUndefined();
  });
  it.each([["revoked"], ["cancelled"], ["superseded"], ["expired"]])("%s is reported as such and never shows the student", async (status) => {
    const r = await run(authority(cert({ verification_status: status, valid: false, disclosure_mode: "named_with_basis", recipient_name: "Asha", class_label: "8" })), { showRecipient: true });
    expect(r.result).toBe(status);
    expect(r.recipient_name).toBeUndefined();
  });
  it("superseded points to the replacement serial only", async () => {
    expect(await run(authority(cert({ verification_status: "superseded", valid: false, superseded_by_serial: "TC/2026/0002" })))).toMatchObject({ result: "superseded", superseded_by_serial: "TC/2026/0002" });
  });
  it("an issued certificate past its own expiry date is expired", async () => {
    expect((await run(authority(cert({ expires_at: "2026-12-10T00:00:00Z" })), { now: new Date("2026-12-19T00:00:00Z") })).result).toBe("expired");
  });
  it("tampered, unknown status or valid:false fail closed as invalid", async () => {
    expect((await run(authority(cert({ verification_status: "tampered", valid: false, tamper_free: false })))).result).toBe("invalid");
    expect((await run(authority(cert({ verification_status: "mystery" })))).result).toBe("invalid");
    expect((await run(authority(cert({ valid: false })))).result).toBe("invalid");
  });
  it("a certificate from another school is invalid even with the same school name", async () => {
    expect(await run(authority(cert({ issuer_ref: "iss_OTHERSCHOOL0000000" })))).toEqual({ result: "invalid" });
  });
  it("without a bound issuer reference the site cannot vouch: unavailable, and Module 25 is not even asked", async () => {
    const verify = vi.fn(async () => ({ found: true as const, certificate: cert() }));
    expect(await checkCertificate({ authority: { verify }, token: V2, expectedIssuerRef: null, showRecipient: false })).toEqual({ result: "unavailable", reason: "issuer_not_bound" });
    expect(verify).not.toHaveBeenCalled();
  });
  it("if Module 25 does not return an issuer reference yet, fail closed and mark the contract pending", async () => {
    const noRef = cert() as Partial<AuthorityCertificate>;
    delete noRef.issuer_ref;
    expect(await run(authority(noRef as AuthorityCertificate))).toEqual({ result: "unavailable", reason: "issuer_contract_pending" });
  });
  it("a name match alone never counts", async () => {
    expect((await run(authority(cert({ issuer_ref: "x" })))).result).not.toBe("valid");
  });
  it.each([
    ["date of birth", { date_of_birth: "2012-01-01" }], ["guardian", { guardian_name: "X" }], ["phone", { phone: "9" }], ["address", { address: "x" }],
    ["internal id", { certificate_id: "1b4e28ba-2fa1-11d2-883f-0016d3cca427" }], ["storage path", { file_path: "tenants/x/y.pdf" }],
    ["legacy status field", { status: "issued" }], ["tenant id", { tenant_id: "t" }],
  ])("rejects an authority response carrying %s", async (_n, extra) => {
    expect(await run(authority(cert(extra)))).toEqual({ result: "unavailable", reason: "contract_violation" });
  });
  it("rejects student details sent while the authority says minimal", async () => {
    expect((await run(authority(cert({ recipient_name: "Asha" })), { showRecipient: true })).reason).toBe("contract_violation");
  });
  it("rejects an older contract version", async () => {
    expect((await run(authority(cert({ contract_version: "1.0" })))).reason).toBe("contract_violation");
  });
  it("a malformed token never reaches the authority; an unknown token is invalid with no details", async () => {
    const verify = vi.fn(async () => ({ found: false as const }));
    expect((await checkCertificate({ authority: { verify }, token: "nope", expectedIssuerRef: ISSUER, showRecipient: false })).result).toBe("invalid");
    expect(verify).not.toHaveBeenCalled();
    expect(await run(authority(null))).toEqual({ result: "invalid" });
  });
  it("timeout and failure give unavailable, never valid", async () => {
    const hang: CertificateAuthority = { verify: () => new Promise(() => undefined) };
    expect(await run(hang, { timeoutMs: 20 })).toEqual({ result: "unavailable", reason: "authority_unavailable" });
    expect((await run({ verify: async () => { throw new Error("db down"); } })).result).toBe("unavailable");
  });
  it("the in-process adapter maps 404 to not found and other errors to unavailable", async () => {
    expect(await run(serviceAuthority(async () => { throw new ApiError(404, "not_found"); }))).toEqual({ result: "invalid" });
    expect((await run(serviceAuthority(async () => { throw new ApiError(500, "server_error"); }))).result).toBe("unavailable");
  });
  it("the http adapter speaks the versioned contract path and never caches", async () => {
    const f = vi.fn(async () => new Response(JSON.stringify(cert()), { status: 200 }));
    expect((await run(httpAuthority("https://m25.local/", f as never))).result).toBe("valid");
    expect((f.mock.calls[0] as unknown as [string])[0]).toBe(`https://m25.local/api/v1/verify/certificate/${V2}`);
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
