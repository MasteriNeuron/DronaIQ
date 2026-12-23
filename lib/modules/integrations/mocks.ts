/**
 * Mock providers for tests and local development ONLY. Each answers the contract in the catalogue with canned data so the
 * connector, the health record and the owners' adapters can be exercised without any network. Nothing here pretends to be a real
 * vendor: every reply carries mocked: true, and these functions are never reachable from a route.
 */
export interface MockOptions { mode?: "ok" | "outage" | "slow" | "error" | "unauthorized"; delayMs?: number }
const reply = (status: number, body: unknown, headers: Record<string, string> = {}) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } });

export function mockProviderFetch(key: string, o: MockOptions = {}): typeof fetch {
  return (async (input: RequestInfo | URL, init?: RequestInit) => {
    const u = new URL(typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url), method = init?.method ?? "GET";
    if (o.mode === "outage") throw new TypeError("fetch failed");
    if (o.mode === "slow") await new Promise((res, rej) => { const t = setTimeout(res, o.delayMs ?? 5000); init?.signal?.addEventListener("abort", () => { clearTimeout(t); rej(Object.assign(new Error("aborted"), { name: "AbortError" })); }); });
    if (o.mode === "error") return reply(503, { error: "unavailable" }, { "retry-after": "30" });
    const auth = new Headers(init?.headers).get("authorization") ?? new Headers(init?.headers).get("x-client-secret");
    if (o.mode === "unauthorized" || (!auth && !u.pathname.endsWith("/health"))) return reply(401, { error: "unauthorized" });
    if (u.pathname === "/health") return reply(200, { ok: true, mocked: true });
    const body = init?.body ? JSON.parse(String(init.body)) : {};
    switch (`${key} ${method} ${u.pathname}`) {
      case "malware_scanner POST /scan": return reply(200, { status: String(body.url ?? "").includes("infected") ? "infected" : "clean", findings: String(body.url ?? "").includes("infected") ? [{ type: "test_signature", detail: "mock" }] : [], scanned_at: "2026-01-01T00:00:00.000Z", mocked: true });
      case "tls_monitor POST /tls/check": return reply(200, { valid: true, expires_at: "2027-01-01T00:00:00.000Z", issuer: "Mock CA", days_left: 90, mocked: true });
      case "domain_verifier POST /domains/verify": return reply(200, { verified: body.token === "valid-token", method: "dns_txt", checked_at: "2026-01-01T00:00:00.000Z", mocked: true });
      case "bgv_provider POST /checks": return reply(202, { check_id: "chk_mock_1", status: "queued", mocked: true });
      case "esign_provider POST /sign": return reply(200, { signature_id: "sig_mock_1", signed_at: "2026-01-01T00:00:00.000Z", certificate_serial: "MOCK-0001", mocked: true });
      case "settlement_bank GET /settlements": return reply(200, { settlements: [{ id: "stl_mock_1", amount_minor: 125000, currency: "INR", settled_at: "2026-01-01T00:00:00.000Z", reference: "UTR-MOCK-1" }], mocked: true });
      default: if (key === "bgv_provider" && /^\/checks\/[\w-]+$/.test(u.pathname)) return reply(200, { check_id: u.pathname.split("/").pop(), status: "complete", result: "clear", mocked: true });
        return reply(404, { error: "not_found", mocked: true });
    }
  }) as typeof fetch;
}
/** A resolver for tests: every name resolves to a public address, so no DNS is used. */
export const publicResolver = async () => ["93.184.216.34"];
