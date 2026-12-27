import { ApiError } from "@/lib/api/errors";
import { timingSafeEqual } from "node:crypto";
import { istToday } from "@/lib/admin/format";

/**
 * Module 1's website wrapper over Module 25's public verification contract v2.0 (GET /api/v1/verify/certificate/:token).
 * Module 25 owns the answer and the privacy of that endpoint. This wrapper (1) accepts only the documented fields, (2) refuses
 * to vouch unless Module 25 names the issuer with an opaque reference that equals the one bound to THIS school, and (3) trims
 * the result. Anything unexpected fails closed as "unavailable"; it is never turned into "valid".
 */
export type AuthorityStatus = "valid" | "revoked" | "cancelled" | "superseded" | "expired" | "tampered";
export interface AuthorityCertificate {
  contract_version: string; disclosure_mode: "minimal" | "named_with_basis"; valid: boolean; tamper_free: boolean; verification_status: AuthorityStatus | string;
  school_name: string; certificate_type: string; category?: string; serial_no: string; academic_year?: string | null; is_duplicate_copy?: boolean;
  issued_at?: string | null; revoked_at?: string | null; expires_at?: string | null; superseded_by_serial?: string | null; verified_at?: string;
  recipient_name?: string | null; class_label?: string | null;
  /** Proposed addition to the contract: opaque, stable, public issuer reference. Not an internal id. Pending in Module 25. */
  issuer_ref?: string;
}
export type AuthorityAnswer = { found: false } | { found: true; certificate: AuthorityCertificate };
export interface CertificateAuthority { verify(token: string, ctx: { ipHash: string | null; userAgent: string | null; signal: AbortSignal }): Promise<AuthorityAnswer> }

/** Legacy code or v2 token. */
export const TOKEN_FORMAT = /^(?:DQ-[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}|DQT_[A-Za-z0-9_-]{43})$/;
export const ISSUER_REF_FORMAT = /^[A-Za-z0-9_-]{16,64}$/;
export type CheckResult = "valid" | "revoked" | "cancelled" | "superseded" | "expired" | "invalid" | "unavailable";
export type PendingReason = "issuer_contract_pending" | "issuer_not_bound" | "contract_violation" | "authority_unavailable";

export interface PublicCertificateCheck {
  result: CheckResult;
  /** Present only when result is "unavailable": why the site could not vouch. Never contains record data. */
  reason?: PendingReason;
  school_name?: string; certificate_type?: string; serial_no?: string; issued_on?: string | null; duplicate_copy?: boolean; superseded_by_serial?: string | null;
  recipient_name?: string | null; class_label?: string | null;
}

const ALLOWED_KEYS = new Set(["contract_version", "disclosure_mode", "valid", "tamper_free", "verification_status", "school_name", "certificate_type", "category", "serial_no", "academic_year", "is_duplicate_copy", "issued_at", "revoked_at", "expires_at", "superseded_by_serial", "verified_at", "recipient_name", "class_label", "issuer_ref"]);
const NOT_VALID: Record<string, CheckResult> = { revoked: "revoked", cancelled: "cancelled", superseded: "superseded", expired: "expired" };
const dayOf = (iso?: string | null) => (iso && !Number.isNaN(Date.parse(iso)) ? istToday(Date.parse(iso)) : null);

/** Problems with what Module 25 sent. A response with a key outside the contract, or student details while it says "minimal", is rejected whole. */
export function contractViolations(c: Record<string, unknown>): string[] {
  const out: string[] = [];
  for (const k of Object.keys(c)) if (!ALLOWED_KEYS.has(k)) out.push(`field not in contract: ${k}`);
  if (typeof c.contract_version !== "string" || !/^2\./.test(c.contract_version)) out.push("contract version is not 2.x");
  if (c.disclosure_mode === "minimal" && (c.recipient_name != null || c.class_label != null)) out.push("student details sent in minimal mode");
  if (c.disclosure_mode !== "minimal" && c.disclosure_mode !== "named_with_basis") out.push("unknown disclosure mode");
  return out;
}

const sameRef = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

export async function checkCertificate(opts: {
  authority: CertificateAuthority; token: string; /** opaque issuer reference bound to the requesting school, or null if not bound yet */ expectedIssuerRef: string | null;
  /** the school's own consent to show recipient details; both this and the authority's policy must allow it */ showRecipient: boolean;
  ipHash?: string | null; userAgent?: string | null; timeoutMs?: number; now?: Date;
}): Promise<PublicCertificateCheck> {
  if (!TOKEN_FORMAT.test(opts.token)) return { result: "invalid" };
  if (!opts.expectedIssuerRef || !ISSUER_REF_FORMAT.test(opts.expectedIssuerRef)) return { result: "unavailable", reason: "issuer_not_bound" };
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), opts.timeoutMs ?? 4000);
  let answer: AuthorityAnswer;
  try {
    answer = await Promise.race([
      opts.authority.verify(opts.token, { ipHash: opts.ipHash ?? null, userAgent: opts.userAgent ?? null, signal: ac.signal }),
      new Promise<never>((_, rej) => ac.signal.addEventListener("abort", () => rej(new Error("timeout")))),
    ]);
  } catch { return { result: "unavailable", reason: "authority_unavailable" }; }
  finally { clearTimeout(timer); }
  if (!answer.found) return { result: "invalid" };
  const c = answer.certificate;
  if (contractViolations(c as unknown as Record<string, unknown>).length > 0) return { result: "unavailable", reason: "contract_violation" };
  if (typeof c.issuer_ref !== "string" || !ISSUER_REF_FORMAT.test(c.issuer_ref)) return { result: "unavailable", reason: "issuer_contract_pending" };
  if (!sameRef(c.issuer_ref, opts.expectedIssuerRef)) return { result: "invalid" };   // issued by another school: this site does not vouch for it
  const status = String(c.verification_status).toLowerCase();
  const base = { school_name: c.school_name, certificate_type: c.certificate_type, serial_no: c.serial_no, issued_on: dayOf(c.issued_at), duplicate_copy: Boolean(c.is_duplicate_copy) };
  if (status in NOT_VALID) return { result: NOT_VALID[status]!, ...base, ...(status === "superseded" ? { superseded_by_serial: c.superseded_by_serial ?? null } : {}) };
  if (status !== "valid" || !c.valid || !c.tamper_free) return { result: "invalid" };    // includes "tampered" and anything unknown
  if (c.expires_at && Date.parse(c.expires_at) <= (opts.now ?? new Date()).getTime()) return { result: "expired", ...base };
  const named = opts.showRecipient && c.disclosure_mode === "named_with_basis";
  return { result: "valid", ...base, ...(named ? { recipient_name: c.recipient_name ?? null, class_label: c.class_label ?? null } : {}) };
}

/** In-process adapter over Module 25's verifyPublicV2 (same service the HTTP route runs, including its visit log and tamper check). */
export function serviceAuthority(verify: (token: string, ipHash: string | null, ua: string | null) => Promise<unknown>): CertificateAuthority {
  return {
    async verify(token, ctx) {
      try { return { found: true, certificate: (await verify(token, ctx.ipHash, ctx.userAgent)) as AuthorityCertificate }; }
      catch (e) { if (e instanceof ApiError && e.status === 404) return { found: false }; throw e; }
    },
  };
}

/** HTTP adapter for the versioned contract, for a remote or controlled implementation. */
export function httpAuthority(baseUrl: string, fetchImpl: typeof fetch = fetch): CertificateAuthority {
  return {
    async verify(token, ctx) {
      const res = await fetchImpl(`${baseUrl.replace(/\/$/, "")}/api/v1/verify/certificate/${encodeURIComponent(token)}`, { signal: ctx.signal, cache: "no-store", headers: { Accept: "application/json" } });
      if (res.status === 404) return { found: false };
      if (!res.ok) throw new Error(`authority ${res.status}`);
      return { found: true, certificate: (await res.json()) as AuthorityCertificate };
    },
  };
}
