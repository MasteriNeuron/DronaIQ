import type { Rpc } from "@/lib/db/rpc";
import type { SignatureProvider, SignatureRequest, SignatureResult } from "@/lib/modules/certificates/signature-adapter";
import { providerRequest, ProviderCallError, type WorkerDeps } from "./worker";

/**
 * Typed adapters for the contracts in the catalogue, so an owning module calls one function instead of building requests.
 * Each goes through providerRequest: the connection's rate limit and quota, its own credentials (decrypted for that call), the
 * address guard, and the health record. They never decide business meaning: M1 decides what an infected site means, M14 owns
 * consent and the hiring decision, M11 owns reconciliation, M25 owns the certificate. No adapter fabricates a result: any
 * failure, refusal or unexpected reply is returned or thrown as such. With the mock providers they prove the contract only.
 */
type J = Record<string, unknown>;
const need = (r: { status: number; json: unknown }, ok: number[] = [200]) => { if (!ok.includes(r.status) || !r.json || typeof r.json !== "object") throw new ProviderCallError("unreachable", `the provider answered ${r.status}`); return r.json as J; };
export interface Ctx { db: Rpc; tenantId: string; connectionId: string; deps?: WorkerDeps }
const req = (c: Ctx, path: string, method: "GET" | "POST", body?: unknown) => providerRequest(c.db, c.tenantId, c.connectionId, path, { method, body }, c.deps);

/** M1: website malware scan. Contract: POST /scan { url } -> { status: clean | infected | error, findings[], scanned_at }. */
export async function scanWebsite(c: Ctx, url: string) {
  if (!/^https:\/\/[^\s]{3,300}$/.test(url)) throw new ProviderCallError("unsafe", "a public https address is required");
  const j = need(await req(c, "/scan", "POST", { url }));
  if (!["clean", "infected", "error"].includes(String(j.status))) throw new ProviderCallError("unreachable", "unexpected scan result");
  return { status: j.status as "clean" | "infected" | "error", findings: (Array.isArray(j.findings) ? j.findings : []) as J[], scannedAt: String(j.scanned_at ?? "") };
}
/** M1: TLS certificate check. Contract: POST /tls/check { host } -> { valid, expires_at, issuer, days_left }. */
export async function checkTls(c: Ctx, host: string) {
  if (!/^[a-z0-9.-]{3,253}$/i.test(host)) throw new ProviderCallError("unsafe", "not a host name");
  const j = need(await req(c, "/tls/check", "POST", { host }));
  return { valid: j.valid === true, expiresAt: String(j.expires_at ?? ""), issuer: String(j.issuer ?? ""), daysLeft: Number(j.days_left ?? 0) };
}
/** M1: domain ownership. Contract: POST /domains/verify { domain, token } -> { verified, method, checked_at }. */
export async function verifyDomain(c: Ctx, domain: string, token: string) {
  if (!/^[a-z0-9.-]{3,253}$/i.test(domain) || token.length < 8 || token.length > 100) throw new ProviderCallError("unsafe", "invalid domain or token");
  const j = need(await req(c, "/domains/verify", "POST", { domain, token }));
  return { verified: j.verified === true, method: String(j.method ?? ""), checkedAt: String(j.checked_at ?? "") };
}
/** M14: background verification. Only what M14 passes goes out; M14 holds the consent. */
export async function createBackgroundCheck(c: Ctx, input: { reference: string; subject: { name: string; dob: string }; checks: Array<"identity" | "address" | "education" | "criminal"> }) {
  const j = need(await req(c, "/checks", "POST", input), [200, 201, 202]);
  return { checkId: String(j.check_id ?? ""), status: String(j.status ?? "queued") };
}
export async function getBackgroundCheck(c: Ctx, checkId: string) {
  if (!/^[A-Za-z0-9_-]{3,80}$/.test(checkId)) throw new ProviderCallError("unsafe", "invalid check id");
  const j = need(await req(c, `/checks/${checkId}`, "GET"));
  return { checkId, status: String(j.status ?? ""), result: (j.result as string | undefined) ?? null };
}
/** M11: settlement feed. M11 reconciles and M12 posts; this only fetches. */
export async function fetchSettlements(c: Ctx, from: string, to: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to)) throw new ProviderCallError("unsafe", "dates must be YYYY-MM-DD");
  const j = need(await req(c, `/settlements?from=${from}&to=${to}`, "GET"));
  return ((Array.isArray(j.settlements) ? j.settlements : []) as J[]).map((s) => ({ id: String(s.id), amountMinor: Number(s.amount_minor), currency: String(s.currency), settledAt: String(s.settled_at), reference: String(s.reference ?? "") }));
}
/** M25: an implementation of M25's own SignatureProvider contract on top of a connection. M25 keeps its fail-closed default until it chooses to use this. */
export function createConnectionSignatureProvider(c: Ctx): SignatureProvider {
  return {
    key: "m30_esign", category: "esign", isMock: false,
    async sign(r: SignatureRequest): Promise<SignatureResult> {
      const base = { providerKey: "m30_esign", providerCategory: "esign" as const, artifactSha256: r.artifactSha256, isMock: false };
      try {
        const j = need(await req(c, "/sign", "POST", { document_sha256: r.artifactSha256, signer_ref: r.signerUserId, reason: r.reason ?? "certificate" }));
        if (!j.signature_id) throw new ProviderCallError("unreachable", "the provider did not return a signature id");
        const mock = j.mocked === true; // a mock answer is never presented as a real signature (M25 rule)
        return { ...base, isMock: mock, providerCategory: mock ? "mock_local" : "esign", status: "signed", providerReference: String(j.signature_id), signedAt: String(j.signed_at ?? new Date().toISOString()), validationMetadata: { certificate_serial: j.certificate_serial ?? null, mocked: j.mocked === true }, failureReason: null };
      } catch (e) { return { ...base, status: "failed", providerReference: null, signedAt: null, validationMetadata: {}, failureReason: e instanceof ProviderCallError ? e.message : "signing failed" }; }
    },
  };
}
