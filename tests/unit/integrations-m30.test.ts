import { describe, expect, it } from "vitest";
import { createHmac, randomBytes } from "node:crypto";
import { CredentialKeyError, decryptCredential, encryptCredential, last4Of, loadKeyring, type Keyring } from "@/lib/modules/integrations/crypto";
import { assertSafeUrl, isPrivateAddress, ProviderTimeoutError, ResponseTooLargeError, safeFetch, UnsafeUrlError } from "@/lib/modules/integrations/ssrf";
import { describeEvent, signBody, signedHeaders, verifyInbound } from "@/lib/modules/integrations/webhook";
import { applyMapping, getPath, MappingError } from "@/lib/modules/integrations/mapping";
import { classify } from "@/lib/modules/integrations/worker";
import { authHeaders } from "@/lib/modules/integrations/service";
import { CATALOGUE, providerOf, publicProvider } from "@/lib/modules/integrations/catalogue";
import { mockProviderFetch, publicResolver } from "@/lib/modules/integrations/mocks";
import * as s from "@/lib/modules/integrations/schemas";

const T = "33333333-3333-4333-8333-333333333333", C = "44444444-4444-4444-8444-444444444444", T2 = "55555555-5555-4555-8555-555555555555";
const ring = (id = "k1"): Keyring => ({ current: { id, key: randomBytes(32) } });
const hdr = (o: Record<string, string>) => ({ get: (n: string) => o[n.toLowerCase()] ?? null });

describe("2 credential encryption", () => {
  it("round trips, hides the secret, and the database shape is v2.<keyid>.<iv>.<tag>.<ct>", () => {
    const k = ring(), ct = encryptCredential("sk_test_SECRET1234", T, C, "api_key", k);
    expect(ct).toMatch(/^v2\.k1\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/); expect(ct).not.toContain("SECRET");
    expect(decryptCredential(ct, T, C, "api_key", k)).toBe("sk_test_SECRET1234"); expect(last4Of("sk_test_SECRET1234")).toBe("1234");
    expect(encryptCredential("sk_test_SECRET1234", T, C, "api_key", k)).not.toBe(ct); // fresh nonce each time
  });
  it("is bound to school, connection and kind; tampering and a missing key fail", () => {
    const k = ring(), ct = encryptCredential("secret-value", T, C, "api_key", k);
    for (const [t, c, kind] of [[T2, C, "api_key"], [T, T2, "api_key"], [T, C, "oauth_token"]] as const) expect(() => decryptCredential(ct, t, c, kind, k)).toThrow(CredentialKeyError);
    const parts = ct.split("."); parts[4] = parts[4]!.slice(0, -2) + (parts[4]!.endsWith("AA") ? "BB" : "AA");
    expect(() => decryptCredential(parts.join("."), T, C, "api_key", k)).toThrow(CredentialKeyError);
    expect(() => decryptCredential(ct, T, C, "api_key", ring("k9"))).toThrow(CredentialKeyError);
    expect(() => decryptCredential("v1.a.b.c", T, C, "api_key", k)).toThrow(CredentialKeyError);
    expect(() => encryptCredential("", T, C, "api_key", k)).toThrow(); expect(() => encryptCredential("x".repeat(2001), T, C, "api_key", k)).toThrow();
  });
  it("a key change keeps old credentials readable through the previous key", () => {
    const oldKey = ring("k1"), ct = encryptCredential("old-secret", T, C, "api_key", oldKey);
    const next: Keyring = { current: { id: "k2", key: randomBytes(32) }, previous: oldKey.current };
    expect(decryptCredential(ct, T, C, "api_key", next)).toBe("old-secret");
    expect(encryptCredential("new", T, C, "api_key", next)).toMatch(/^v2\.k2\./);
  });
  it("the keyring is read from the environment and refuses a missing or short key", () => {
    expect(() => loadKeyring({})).toThrow(CredentialKeyError); expect(() => loadKeyring({ INTEGRATION_CREDENTIAL_KEY: Buffer.alloc(16).toString("base64") })).toThrow(CredentialKeyError);
    const r = loadKeyring({ INTEGRATION_CREDENTIAL_KEY: randomBytes(32).toString("base64"), INTEGRATION_CREDENTIAL_KEY_ID: "k7", INTEGRATION_CREDENTIAL_KEY_PREV: randomBytes(32).toString("base64"), INTEGRATION_CREDENTIAL_KEY_PREV_ID: "k6" });
    expect(r.current.id).toBe("k7"); expect(r.previous?.id).toBe("k6");
    expect(() => loadKeyring({ INTEGRATION_CREDENTIAL_KEY: randomBytes(32).toString("base64"), INTEGRATION_CREDENTIAL_KEY_PREV: randomBytes(32).toString("base64") })).toThrow(CredentialKeyError);
  });
});

describe("SSRF and unsafe address protection", () => {
  const pub = publicResolver;
  it("refuses private, loopback, link-local, metadata and mapped addresses", () => {
    for (const ip of ["127.0.0.1", "10.1.2.3", "172.16.0.1", "172.31.255.255", "192.168.1.1", "169.254.169.254", "100.64.0.1", "0.0.0.0", "224.0.0.1", "::1", "::", "fe80::1", "fd00::1", "::ffff:127.0.0.1", "::ffff:10.0.0.1"]) expect(isPrivateAddress(ip), ip).toBe(true);
    for (const ip of ["93.184.216.34", "8.8.8.8", "172.32.0.1", "2606:4700:4700::1111"]) expect(isPrivateAddress(ip), ip).toBe(false);
  });
  it("refuses http, credentials in the address, IP literals, odd ports, local names, and names that resolve to a private address", async () => {
    for (const u of ["http://api.example.test/x", "https://u:p@api.example.test/", "https://127.0.0.1/", "https://[::1]/", "https://169.254.169.254/latest", "https://api.example.test:8443/", "https://localhost/", "https://printer.local/", "https://intranet/", "https://db.internal/", "not a url", "ftp://x.example.test/", "https://2130706433/"])
      await expect(assertSafeUrl(u, { resolve: pub }), u).rejects.toBeInstanceOf(UnsafeUrlError);
    await expect(assertSafeUrl("https://rebind.example.test/", { resolve: async () => ["93.184.216.34", "10.0.0.8"] })).rejects.toThrow(/private/);
    await expect(assertSafeUrl("https://gone.example.test/", { resolve: async () => { throw new Error("nx"); } })).rejects.toThrow(/resolved/);
    expect((await assertSafeUrl("https://api.example.test/ok?x=1", { resolve: pub })).hostname).toBe("api.example.test");
  });
  it("enforces the provider's allowed hosts, including wildcard suffixes", async () => {
    await expect(assertSafeUrl("https://evil.example.test/", { allowedHosts: ["api.razorpay.com"], resolve: pub })).rejects.toThrow(/not allowed for this provider/);
    await expect(assertSafeUrl("https://api.razorpay.com.evil.test/", { allowedHosts: ["api.razorpay.com"], resolve: pub })).rejects.toThrow();
    await expect(assertSafeUrl("https://api.razorpay.com/v1", { allowedHosts: ["api.razorpay.com"], resolve: pub })).resolves.toBeInstanceOf(URL);
    await expect(assertSafeUrl("https://x.vendor.test/", { allowedHosts: ["*.vendor.test"], resolve: pub })).resolves.toBeInstanceOf(URL);
    await expect(assertSafeUrl("https://vendor.test/", { allowedHosts: ["*.vendor.test"], resolve: pub })).rejects.toThrow();
  });
  it("does not follow redirects, times out, and caps the reply size", async () => {
    let seen: RequestInit | undefined;
    const redirect = (async (_u: unknown, init?: RequestInit) => { seen = init; return new Response("", { status: 302, headers: { location: "https://169.254.169.254/" } }); }) as typeof fetch;
    const r = await safeFetch("https://api.example.test/", { fetchImpl: redirect, resolve: pub }); expect(r.status).toBe(302); expect(seen?.redirect).toBe("manual");
    await expect(safeFetch("https://api.example.test/", { fetchImpl: mockProviderFetch("x", { mode: "slow", delayMs: 5000 }), resolve: pub, timeoutMs: 30 })).rejects.toBeInstanceOf(ProviderTimeoutError);
    const big = (async () => new Response("x".repeat(5000))) as typeof fetch;
    await expect(safeFetch("https://api.example.test/", { fetchImpl: big, resolve: pub, maxBytes: 1000 })).rejects.toBeInstanceOf(ResponseTooLargeError);
    await expect(safeFetch("https://127.0.0.1/", { fetchImpl: big, resolve: pub })).rejects.toBeInstanceOf(UnsafeUrlError);
  });
});

describe("4, 5 webhook signatures and replay windows", () => {
  const body = JSON.stringify({ id: "evt_1", type: "student.updated" }), secret = "whsec_test";
  it("the generic scheme verifies the exact body, rejects tampering, a wrong secret and an old timestamp", () => {
    const now = 1_800_000_000_000, h = signedHeaders(secret, body, "evt_1", now);
    expect(verifyInbound("hmac_sha256", { rawBody: body, headers: hdr(h), secret, toleranceSeconds: 300, now })).toEqual({ ok: true });
    expect(verifyInbound("hmac_sha256", { rawBody: body + " ", headers: hdr(h), secret, toleranceSeconds: 300, now })).toEqual({ ok: false, reason: "bad_signature" });
    expect(verifyInbound("hmac_sha256", { rawBody: body, headers: hdr(h), secret: "other", toleranceSeconds: 300, now })).toEqual({ ok: false, reason: "bad_signature" });
    expect(verifyInbound("hmac_sha256", { rawBody: body, headers: hdr(h), secret, toleranceSeconds: 300, now: now + 301_000 })).toEqual({ ok: false, reason: "stale_timestamp" });
    expect(verifyInbound("hmac_sha256", { rawBody: body, headers: hdr(h), secret, toleranceSeconds: 300, now: now - 301_000 })).toEqual({ ok: false, reason: "stale_timestamp" });
    expect(verifyInbound("hmac_sha256", { rawBody: body, headers: hdr({}), secret, toleranceSeconds: 300, now })).toEqual({ ok: false, reason: "missing_signature" });
    expect(verifyInbound("hmac_sha256", { rawBody: body, headers: hdr({ ...h, "x-droniq-signature": "v1=" }), secret, toleranceSeconds: 300, now }).ok).toBe(false);
    // a captured signature cannot be moved to a different timestamp
    const moved = { ...h, "x-droniq-timestamp": String(Math.floor(now / 1000) + 5) };
    expect(verifyInbound("hmac_sha256", { rawBody: body, headers: hdr(moved), secret, toleranceSeconds: 300, now })).toEqual({ ok: false, reason: "bad_signature" });
  });
  it("Razorpay, Cashfree and Meta use the same verifiers the owning modules use", () => {
    const rz = createHmac("sha256", secret).update(body).digest("hex");
    expect(verifyInbound("razorpay", { rawBody: body, headers: hdr({ "x-razorpay-signature": rz }), secret, toleranceSeconds: 300 }).ok).toBe(true);
    expect(verifyInbound("razorpay", { rawBody: body, headers: hdr({ "x-razorpay-signature": "00" }), secret, toleranceSeconds: 300 }).ok).toBe(false);
    const now = Date.now(), ts = String(Math.floor(now / 1000)), cf = createHmac("sha256", secret).update(ts + body).digest("base64");
    expect(verifyInbound("cashfree", { rawBody: body, headers: hdr({ "x-webhook-signature": cf, "x-webhook-timestamp": ts }), secret, toleranceSeconds: 300, now }).ok).toBe(true);
    expect(verifyInbound("cashfree", { rawBody: body, headers: hdr({ "x-webhook-signature": cf, "x-webhook-timestamp": ts }), secret, toleranceSeconds: 300, now: now + 400_000 }).ok).toBe(false);
    const meta = "sha256=" + createHmac("sha256", secret).update(body).digest("hex");
    expect(verifyInbound("meta", { rawBody: body, headers: hdr({ "x-hub-signature-256": meta }), secret, toleranceSeconds: 300 }).ok).toBe(true);
    expect(verifyInbound("meta", { rawBody: body, headers: hdr({ "x-hub-signature-256": "sha256=00" }), secret, toleranceSeconds: 300 }).ok).toBe(false);
    expect(verifyInbound("meta", { rawBody: body, headers: hdr({}), secret, toleranceSeconds: 300 })).toEqual({ ok: false, reason: "missing_signature" });
  });
  it("event ids come from the provider's own fields, so a replay carries the same id", () => {
    expect(describeEvent("hmac_sha256", { id: "evt_9", type: "a.b" }, hdr({}))).toEqual({ id: "evt_9", type: "a.b" });
    expect(describeEvent("hmac_sha256", { type: "a.b" }, hdr({ "x-droniq-event-id": "hdr_1" }))).toBeNull(); // an unsigned header is never trusted as the event id
    expect(describeEvent("razorpay", { event: "payment.captured", id: "x" }, hdr({ "x-razorpay-event-id": "ev_1" }))).toEqual({ id: "ev_1", type: "payment.captured" });
    expect(describeEvent("hmac_sha256", { type: "a.b" }, hdr({}))).toBeNull(); expect(describeEvent("hmac_sha256", { id: 5, type: "x" }, hdr({}))).toBeNull();
    expect(signBody("k", 1, "b")).toBe(createHmac("sha256", "k").update("1.b").digest("hex"));
  });
});

describe("mapping engine", () => {
  const src = { student: { full_name: "  Asha Rao ", class: "5", phone: "098765 43210", fee: "1,250.50", paid: "yes", joined: "2026-04-01" } };
  it("applies the fixed transforms and nests the output", () => {
    const out = applyMapping([{ from: "student.full_name", to: "name", transform: "trim" }, { from: "student.class", to: "grade.label", transform: "map", values: { "5": "V" } }, { from: "student.phone", to: "contact.phone", transform: "phone_in" },
      { from: "student.fee", to: "amount", transform: "number" }, { from: "student.paid", to: "paid", transform: "boolean" }, { from: "student.joined", to: "joined_at", transform: "date_iso" }, { from: "student.nick", to: "nick", transform: "default", default: "-" }, { from: "student.full_name", to: "upper", transform: "upper" }], src);
    expect(out).toEqual({ name: "Asha Rao", grade: { label: "V" }, contact: { phone: "+919876543210" }, amount: 1250.5, paid: true, joined_at: "2026-04-01T00:00:00.000Z", nick: "-", upper: "  ASHA RAO " });
  });
  it("rejects bad numbers, dates, phones and missing required fields, and cannot touch the prototype", () => {
    expect(() => applyMapping([{ from: "x", to: "y", transform: "number" }], { x: "abc" })).toThrow(MappingError);
    expect(() => applyMapping([{ from: "x", to: "y", transform: "date_iso" }], { x: "nope" })).toThrow(MappingError);
    expect(() => applyMapping([{ from: "x", to: "y", transform: "phone_in" }], { x: "12345" })).toThrow(MappingError);
    expect(() => applyMapping([{ from: "x", to: "y", required: true }], {})).toThrow(MappingError);
    expect(() => applyMapping([{ from: "x", to: "__proto__.polluted" }], { x: 1 })).toThrow();
    expect(() => applyMapping([{ from: "a", to: "constructor.prototype.p" }], { a: 1 })).toThrow();
    expect(getPath({ a: 1 }, "__proto__.toString")).toBeUndefined(); expect(getPath({}, "constructor")).toBeUndefined();
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    expect(applyMapping([{ from: "missing", to: "y" }], {})).toEqual({});
  });
});

describe("delivery classification, auth headers, catalogue, schemas", () => {
  it("2xx delivered; 408/429/5xx retry; other 4xx permanent; 429 and 4xx mean the receiver is reachable", () => {
    expect(classify(200)).toEqual({ ok: true, permanent: false, reachable: true }); expect(classify(204).ok).toBe(true);
    expect(classify(503)).toEqual({ ok: false, permanent: false, reachable: false }); expect(classify(500).reachable).toBe(false);
    expect(classify(429)).toEqual({ ok: false, permanent: false, reachable: true }); expect(classify(408).permanent).toBe(false);
    expect(classify(400)).toEqual({ ok: false, permanent: true, reachable: true }); expect(classify(404).permanent).toBe(true); expect(classify(302).permanent).toBe(true);
  });
  it("builds provider auth headers only from decrypted credentials and safe header names", () => {
    expect(authHeaders("api_key", [{ kind: "api_key", secret: "K" }], {})).toEqual({ authorization: "Bearer K" });
    expect(authHeaders("api_key", [{ kind: "api_key", secret: "K" }], { api_key_header: "x-api-key" })).toEqual({ "x-api-key": "K" });
    expect(authHeaders("api_key", [{ kind: "api_key", secret: "K" }], { api_key_header: "x\r\nevil: 1" })).toEqual({ authorization: "Bearer K" });
    expect(authHeaders("basic", [{ kind: "basic", secret: "u:p" }], {})).toEqual({ authorization: `Basic ${Buffer.from("u:p").toString("base64")}` });
    expect(authHeaders("client_secret", [{ kind: "client_secret", secret: "S" }], { client_id: "ID" })).toEqual({ "x-client-id": "ID", "x-client-secret": "S" });
    expect(authHeaders("api_key", [], {})).toEqual({});
  });
  it("the catalogue is honest: every provider has an owner and a status, M1 and M14 have no real vendor, and nothing secret is public", () => {
    expect(new Set(CATALOGUE.map((p) => p.key)).size).toBe(CATALOGUE.length);
    for (const p of CATALOGUE) { expect(p.owner).toMatch(/^M[0-9]{1,2}$/); expect(["adapter_ready", "contract_only", "managed_by_owner"]).toContain(p.status); expect(p.notes.length).toBeGreaterThan(10); }
    for (const k of ["malware_scanner", "tls_monitor", "domain_verifier"]) { expect(providerOf(k)?.owner).toBe("M1"); expect(providerOf(k)?.status).toBe("contract_only"); }
    expect(providerOf("bgv_provider")).toMatchObject({ owner: "M14", status: "contract_only" });
    for (const k of ["razorpay", "cashfree", "settlement_bank"]) expect(providerOf(k)?.owner).toBe("M11");
    for (const k of ["msg91", "meta_whatsapp", "resend", "web_push"]) expect(providerOf(k)).toMatchObject({ owner: "M18", status: "managed_by_owner" });
    expect(providerOf("gps_partner")).toMatchObject({ owner: "M15", status: "managed_by_owner" });
    for (const k of ["object_storage", "esign_provider"]) expect(providerOf(k)?.owner).toBe("M25");
    expect(JSON.stringify(CATALOGUE.map(publicProvider))).not.toMatch(/secret_ciphertext|password/i);
  });
  it("request schemas are strict: unknown fields, plain http, unknown providers and oversize lists are refused", () => {
    const ok = { provider_key: "razorpay", environment: "sandbox", label: "Razorpay sandbox" };
    expect(s.connectionCreate.safeParse(ok).success).toBe(true);
    expect(s.connectionCreate.safeParse({ ...ok, tenant_id: T }).success).toBe(false); expect(s.connectionCreate.safeParse({ ...ok, provider_key: "nope" }).success).toBe(false);
    expect(s.connectionCreate.safeParse({ ...ok, provider_key: "custom_erp", base_url: "http://x.test" }).success).toBe(false);
    expect(s.credentialSet.safeParse({ kind: "api_key", secret: "x", extra: 1 }).success).toBe(false); expect(s.credentialSet.safeParse({ kind: "password", secret: "x" }).success).toBe(false);
    expect(s.subscriptionCreate.safeParse({ name: "abc", target_url: "https://a.test/x", event_types: [] }).success).toBe(false);
    expect(s.subscriptionCreate.safeParse({ name: "abc", target_url: "https://a.test/x", event_types: ["a.b"], payload_fields: ["Bad Field"] }).success).toBe(false);
    expect(s.deliveryQuery.safeParse({ limit: "500" }).success).toBe(false); expect(s.usageQuery.parse({}).days).toBe(7);
  });
});
