import { ApiError } from "@/lib/api/errors";

/** What the authoritative certificate service (Module 25) tells us. Module 1 never reads certificate tables itself. */
export interface AuthorityCertificate {
  valid: boolean; tamper_free: boolean; status: string; school_name: string; certificate_type: string; serial_no: string;
  recipient_name?: string | null; class_label?: string | null; academic_year?: string | null; is_duplicate_copy?: boolean;
  issued_at?: string | null; revoked_at?: string | null; expires_at?: string | null;
}
export type AuthorityAnswer = { found: false } | { found: true; certificate: AuthorityCertificate };
export interface CertificateAuthority { verify(code: string, ctx: { ipHash: string | null; userAgent: string | null; signal: AbortSignal }): Promise<AuthorityAnswer> }

export const CODE_FORMAT = /^DQ-[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}$/;
export type CheckResult = "valid" | "revoked" | "cancelled" | "superseded" | "expired" | "invalid" | "unavailable";

/** The public answer. Identifiable student details exist only when the school's disclosure policy allows them, and only for a valid certificate. */
export interface PublicCertificateCheck {
  result: CheckResult;
  school_name?: string; certificate_type?: string; serial_no?: string; issued_on?: string | null; duplicate_copy?: boolean;
  recipient_name?: string | null; class_label?: string | null; academic_year?: string | null;
}

const NOT_VALID: Record<string, CheckResult> = { revoked: "revoked", cancelled: "cancelled", superseded: "superseded", expired: "expired" };
const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, " ");
const dayOf = (iso?: string | null) => (iso && !Number.isNaN(Date.parse(iso)) ? new Date(iso).toISOString().slice(0, 10) : null);

export async function checkCertificate(opts: {
  authority: CertificateAuthority; code: string; school: { name: string }; showRecipient: boolean;
  ipHash?: string | null; userAgent?: string | null; timeoutMs?: number; now?: Date;
}): Promise<PublicCertificateCheck> {
  if (!CODE_FORMAT.test(opts.code)) return { result: "invalid" };
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), opts.timeoutMs ?? 4000);
  let answer: AuthorityAnswer;
  try {
    answer = await Promise.race([
      opts.authority.verify(opts.code, { ipHash: opts.ipHash ?? null, userAgent: opts.userAgent ?? null, signal: ac.signal }),
      new Promise<never>((_, rej) => ac.signal.addEventListener("abort", () => rej(new Error("timeout")))),
    ]);
  } catch {
    return { result: "unavailable" };            // never "valid" when the authority did not answer
  } finally { clearTimeout(timer); }
  if (!answer.found) return { result: "invalid" };
  const c = answer.certificate;
  if (norm(c.school_name) !== norm(opts.school.name)) return { result: "invalid" };   // a school's site never vouches for another school's certificate
  const base = { school_name: c.school_name, certificate_type: c.certificate_type, serial_no: c.serial_no, issued_on: dayOf(c.issued_at), duplicate_copy: Boolean(c.is_duplicate_copy) };
  const status = c.status.toLowerCase();
  const expired = c.expires_at ? Date.parse(c.expires_at) <= (opts.now ?? new Date()).getTime() : false;
  if (status in NOT_VALID) return { result: NOT_VALID[status]!, ...base };
  if (status !== "issued" || !c.valid || !c.tamper_free) return { result: "invalid" };
  if (expired) return { result: "expired", ...base };
  return { result: "valid", ...base, ...(opts.showRecipient ? { recipient_name: c.recipient_name ?? null, class_label: c.class_label ?? null, academic_year: c.academic_year ?? null } : {}) };
}

/** In-process adapter over Module 25's own verification service (same code the legacy route runs, including its visit log and tamper check). */
export function serviceAuthority(verifyPublic: (code: string, ipHash: string | null, ua: string | null) => Promise<unknown>): CertificateAuthority {
  return {
    async verify(code, ctx) {
      try { return { found: true, certificate: (await verifyPublic(code, ctx.ipHash, ctx.userAgent)) as AuthorityCertificate }; }
      catch (e) { if (e instanceof ApiError && e.status === 404) return { found: false }; throw e; }
    },
  };
}

/** HTTP adapter for the versioned contract GET /api/v1/verify/certificate/:code (used against a remote or controlled implementation). */
export function httpAuthority(baseUrl: string, fetchImpl: typeof fetch = fetch): CertificateAuthority {
  return {
    async verify(code, ctx) {
      const res = await fetchImpl(`${baseUrl.replace(/\/$/, "")}/api/v1/verify/certificate/${encodeURIComponent(code)}`, { signal: ctx.signal, cache: "no-store", headers: { Accept: "application/json" } });
      if (res.status === 404) return { found: false };
      if (!res.ok) throw new Error(`authority ${res.status}`);
      return { found: true, certificate: (await res.json()) as AuthorityCertificate };
    },
  };
}
