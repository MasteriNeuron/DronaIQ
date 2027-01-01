import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import type { CertificateClearances, CertificateType, RecipientSnapshot } from "./schemas";

const HTML_ESCAPE_MAP: Record<string, string> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
};

/** Strictly escapes HTML special characters to eliminate stored XSS in rendered certificates. */
export function escapeHtml(input: string): string {
  return input.replace(/[&<>"']/g, (ch) => HTML_ESCAPE_MAP[ch] ?? ch);
}

export interface TemplateVariables {
  student_name: string;
  father_name?: string;
  mother_name?: string;
  admission_no: string;
  class_label: string;
  academic_year: string;
  issue_date: string;
  serial_no: string;
  conduct?: string;
  reason_for_leaving?: string;
}

export const DEFAULT_CERTIFICATE_TEMPLATES: Record<CertificateType, string> = {
  tc:
    "<p>This is to certify that <strong>{{student_name}}</strong> (Admission No: {{admission_no}}), " +
    "son/daughter of Shri {{father_name}} and Smt. {{mother_name}}, was a bonafide student of " +
    "Class {{class_label}} during Academic Year {{academic_year}}.</p>" +
    "<p>Conduct: {{conduct}}. Reason for leaving: {{reason_for_leaving}}.</p>" +
    "<p>Serial No: {{serial_no}} | Issued on: {{issue_date}}</p>",
  bonafide:
    "<p>This is to certify that <strong>{{student_name}}</strong> (Admission No: {{admission_no}}), " +
    "son/daughter of Shri {{father_name}} and Smt. {{mother_name}}, is a bonafide student of " +
    "Class {{class_label}} for the Academic Year {{academic_year}}.</p>" +
    "<p>Serial No: {{serial_no}} | Issued on: {{issue_date}}</p>",
  character:
    "<p>This is to certify that <strong>{{student_name}}</strong> (Admission No: {{admission_no}}), " +
    "son/daughter of Shri {{father_name}}, studied in Class {{class_label}} during Academic Year {{academic_year}} " +
    "and bears a <strong>{{conduct}}</strong> moral character.</p>" +
    "<p>Serial No: {{serial_no}} | Issued on: {{issue_date}}</p>",
  study:
    "<p>This is to certify that <strong>{{student_name}}</strong> (Admission No: {{admission_no}}) " +
    "is studying in Class {{class_label}} during Academic Year {{academic_year}}.</p>" +
    "<p>Serial No: {{serial_no}} | Issued on: {{issue_date}}</p>",
  achievement:
    "<p>Awarded to <strong>{{student_name}}</strong> (Admission No: {{admission_no}}), Class {{class_label}}, " +
    "for outstanding achievement during Academic Year {{academic_year}}.</p>" +
    "<p>Serial No: {{serial_no}} | Issued on: {{issue_date}}</p>",
  migration:
    "<p>Migration Certificate issued to <strong>{{student_name}}</strong> (Admission No: {{admission_no}}), " +
    "Class {{class_label}}, Academic Year {{academic_year}}.</p>" +
    "<p>Serial No: {{serial_no}} | Issued on: {{issue_date}}</p>",
};

/** Renders a certificate template with strict HTML-escaping of every interpolated value. */
export function renderCertificateTemplate(template: string, vars: TemplateVariables): string {
  const dict: Record<string, string> = {
    student_name: escapeHtml(vars.student_name),
    father_name: escapeHtml(vars.father_name ?? "N/A"),
    mother_name: escapeHtml(vars.mother_name ?? "N/A"),
    admission_no: escapeHtml(vars.admission_no),
    class_label: escapeHtml(vars.class_label),
    academic_year: escapeHtml(vars.academic_year),
    issue_date: escapeHtml(vars.issue_date),
    serial_no: escapeHtml(vars.serial_no),
    conduct: escapeHtml(vars.conduct ?? "Good"),
    reason_for_leaving: escapeHtml(vars.reason_for_leaving ?? "N/A"),
  };

  // The templates say "Class {{class_label}}" and some schools store the label as "Class 8": never print "Class Class 8" on a certificate.
  return template.replace(/\{\{\s*([a-z_]+)\s*\}\}/g, (_, key: string) => dict[key] ?? "").replace(/\bClass\s+(?=Class\b)/gi, "");
}

/** Recursively canonicalizes JSON values with sorted object keys for deterministic hashing. */
export function canonicalizeJson(value: unknown): string {
  if (value === null || typeof value !== "object") {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => canonicalizeJson(item)).join(",")}]`;
  }
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj)
    .filter((k) => obj[k] !== undefined)
    .sort();
  const entries = keys.map((k) => `${JSON.stringify(k)}:${canonicalizeJson(obj[k])}`);
  return `{${entries.join(",")}}`;
}

export interface CertificateHashInput {
  tenant_id: string;
  serial_no: string;
  certificate_type: CertificateType;
  academic_year_label: string;
  recipient_snapshot_json: RecipientSnapshot;
}

/** Computes SHA-256 over the canonical certificate payload. */
export function computeCertificateHash(input: CertificateHashInput): string {
  const canonical = canonicalizeJson({
    tenant_id: input.tenant_id,
    serial_no: input.serial_no,
    certificate_type: input.certificate_type,
    academic_year_label: input.academic_year_label,
    recipient_snapshot_json: input.recipient_snapshot_json,
  });
  return createHash("sha256").update(canonical, "utf8").digest("hex");
}

/** Verifies that the stored payload_sha256 matches the recomputed canonical hash using constant-time comparison. */
export function verifyCertificateHash(
  input: CertificateHashInput & { payload_sha256: string | null | undefined },
): boolean {
  if (!input.payload_sha256 || !/^[0-9a-f]{64}$/i.test(input.payload_sha256)) return false;
  const expected = computeCertificateHash({
    tenant_id: input.tenant_id,
    serial_no: input.serial_no,
    certificate_type: input.certificate_type,
    academic_year_label: input.academic_year_label,
    recipient_snapshot_json: input.recipient_snapshot_json,
  });
  const a = Buffer.from(expected.toLowerCase(), "hex");
  const b = Buffer.from(input.payload_sha256.toLowerCase(), "hex");
  return a.length === b.length && timingSafeEqual(a, b);
}

const CODE_ALPHABET = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";

/** Generates a cryptographically random URL-safe verification code: DQ-XXXX-XXXX-XXXX. */
export function generateVerificationCode(): string {
  const bytes = randomBytes(12);
  let raw = "";
  for (let i = 0; i < 12; i += 1) {
    raw += CODE_ALPHABET[(bytes[i] ?? 0) % CODE_ALPHABET.length]!;
  }
  return `DQ-${raw.slice(0, 4)}-${raw.slice(4, 8)}-${raw.slice(8, 12)}`;
}

/**
 * Enforces the No-Dues gate for Transfer Certificates (`tc`):
 * `clearances_json.fee_cleared === true` is required unless a principal/super_admin provides `override_reason`.
 */
export function validateTcClearance(
  certificateType: CertificateType,
  clearances: CertificateClearances,
  actorRole: string,
): { ok: true } | { ok: false; reason: string } {
  if (certificateType !== "tc") return { ok: true };
  if (clearances.fee_cleared === true) return { ok: true };

  const isPrincipal = actorRole === "principal" || actorRole === "super_admin";
  if (isPrincipal && clearances.override_reason && clearances.override_reason.trim().length >= 3) {
    return { ok: true };
  }

  return {
    ok: false,
    reason: "Transfer Certificate requires fee_cleared=true or a principal override_reason",
  };
}

export interface PublicVerificationSource {
  school_name: string;
  certificate_type: CertificateType;
  serial_no: string;
  academic_year_label: string;
  is_duplicate_copy: boolean;
  status: string;
  issued_at: string | null;
  revoked_at: string | null;
  recipient_snapshot_json: RecipientSnapshot;
}

export interface PublicVerificationResponse {
  valid: boolean;
  tamper_free: boolean;
  school_name: string;
  certificate_type: CertificateType;
  serial_no: string;
  recipient_name: string;
  class_label: string;
  academic_year: string;
  is_duplicate_copy: boolean;
  status: string;
  issued_at: string | null;
  revoked_at: string | null;
}

/**
 * Projects an issued/revoked certificate to a strictly non-PII public verification payload.
 * Never exposes phone numbers, addresses, emails, DOBs, or internal UUIDs.
 */
export function toPublicVerificationResponse(
  source: PublicVerificationSource,
  tamperFree: boolean,
): PublicVerificationResponse {
  return {
    valid: source.status === "issued" && tamperFree,
    tamper_free: tamperFree,
    school_name: source.school_name,
    certificate_type: source.certificate_type,
    serial_no: source.serial_no,
    recipient_name: source.recipient_snapshot_json.full_name,
    class_label: source.recipient_snapshot_json.class_label,
    academic_year: source.academic_year_label,
    is_duplicate_copy: source.is_duplicate_copy,
    status: source.status,
    issued_at: source.issued_at,
    revoked_at: source.revoked_at,
  };
}

const ALLOWED_TAGS = new Set(["p", "strong", "em", "b", "i", "u", "br", "h1", "h2", "h3", "h4", "ul", "ol", "li", "div", "span", "hr", "small", "table", "thead", "tbody", "tr", "td", "th"]);
const KNOWN_PLACEHOLDERS = new Set(["student_name", "father_name", "mother_name", "admission_no", "class_label", "academic_year", "issue_date", "serial_no", "conduct", "reason_for_leaving"]);

/**
 * A stored template is rendered as HTML, so only a small tag set with NO attributes is accepted (no script, style, event handlers,
 * links or images), and only known {{placeholders}}. Returns the problems found; an empty list means the template is safe.
 */
export function validateCertificateTemplate(body: string): string[] {
  const problems: string[] = [];
  for (const m of body.matchAll(/<\/?\s*([a-zA-Z][a-zA-Z0-9-]*)([^>]*)>/g)) {
    const tag = m[1]!.toLowerCase();
    if (!ALLOWED_TAGS.has(tag)) problems.push(`tag <${tag}> is not allowed`);
    else if (m[2]!.trim().replace(/\/$/, "").trim() !== "") problems.push(`attributes are not allowed on <${tag}>`);
  }
  if (/<\s*[^a-zA-Z/\s]/.test(body) || /<\s*!/.test(body)) problems.push("comments and malformed tags are not allowed");
  for (const m of body.matchAll(/\{\{\s*([^}]*?)\s*\}\}/g)) {
    if (!KNOWN_PLACEHOLDERS.has(m[1]!)) problems.push(`unknown placeholder {{${m[1]}}}`);
  }
  return [...new Set(problems)];
}

// ---------------------------------------------------------------------------
// Module 25 v2 helpers: secure token digests, words formatting, v2 verification
// ---------------------------------------------------------------------------

/** Generates an unpredictable 256-bit base64url QR token and returns its SHA-256 digest (only the digest is stored). */
export function generateSecureVerificationToken(): { rawToken: string; tokenDigest: string; tokenPrefix: string } {
  const rawToken = `DQT_${randomBytes(32).toString("base64url")}`;
  return {
    rawToken,
    tokenDigest: hashVerificationToken(rawToken),
    tokenPrefix: rawToken.slice(0, 10),
  };
}

export function hashVerificationToken(rawToken: string): string {
  return createHash("sha256").update(rawToken.trim(), "utf8").digest("hex");
}

/** Constant-time comparison for 64-char SHA-256 hex digests using node:crypto timingSafeEqual. */
export function compareHexDigestConstantTime(aHex: string | null | undefined, bHex: string | null | undefined): boolean {
  if (!aHex || !bHex || !/^[0-9a-f]{64}$/i.test(aHex) || !/^[0-9a-f]{64}$/i.test(bHex)) return false;
  const a = Buffer.from(aHex.toLowerCase(), "hex");
  const b = Buffer.from(bHex.toLowerCase(), "hex");
  return a.length === b.length && timingSafeEqual(a, b);
}

const ONES = [
  "", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine",
  "Ten", "Eleven", "Twelve", "Thirteen", "Fourteen", "Fifteen", "Sixteen", "Seventeen", "Eighteen", "Nineteen",
];
const TENS = ["", "", "Twenty", "Thirty", "Forty", "Fifty", "Sixty", "Seventy", "Eighty", "Ninety"];
const MONTH_NAMES = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

function underHundred(n: number): string {
  if (n < 20) return ONES[n] ?? "";
  return `${TENS[Math.floor(n / 10)] ?? ""}${n % 10 ? ` ${ONES[n % 10]}` : ""}`.trim();
}

export function numberToWords(value: number): string {
  if (!Number.isInteger(value) || value < 0 || value > 99_99_999) return String(value);
  if (value === 0) return "Zero";
  const parts: string[] = [];
  const lakhs = Math.floor(value / 100_000);
  const thousands = Math.floor((value % 100_000) / 1_000);
  const hundreds = Math.floor((value % 1_000) / 100);
  const rest = value % 100;
  if (lakhs) parts.push(`${underHundred(lakhs)} Lakh`);
  if (thousands) parts.push(`${underHundred(thousands)} Thousand`);
  if (hundreds) parts.push(`${ONES[hundreds]} Hundred`);
  if (rest) parts.push(underHundred(rest));
  return parts.join(" ");
}

/** Converts an ISO YYYY-MM-DD date string into words, e.g. "Fifteenth August Two Thousand Twenty Six". */
export function formatDateInWords(isoDate: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(isoDate);
  if (!m) return isoDate;
  const year = Number(m[1]), month = Number(m[2]), day = Number(m[3]);
  const monthName = MONTH_NAMES[month - 1];
  if (!monthName || day < 1 || day > 31) return isoDate;
  return `${numberToWords(day)} ${monthName} ${numberToWords(year)}`;
}

export type PublicVerificationStatusV2 = "valid" | "cancelled" | "superseded" | "expired" | "revoked" | "tampered";

export type PublicDisclosureMode = "minimal" | "named_with_basis";
export type PublicDisclosureField = "recipient_name" | "class_label";

export interface PublicVerificationV2Source {
  school_name: string;
  type_code: string;
  category: string;
  serial_no: string;
  academic_year_label: string;
  is_duplicate_copy: boolean;
  verification_status: string;
  issued_at: string | null;
  revoked_at: string | null;
  expires_at: string | null;
  superseded_by_serial: string | null;
  canonical_snapshot: Record<string, unknown>;
  /** Defaults strictly to `minimal` (no student name or class exposed publicly). */
  public_disclosure_mode?: PublicDisclosureMode;
  public_disclosure_fields?: readonly PublicDisclosureField[];
}

export interface PublicVerificationV2Response {
  contract_version: "2.0";
  disclosure_mode: PublicDisclosureMode;
  valid: boolean;
  tamper_free: boolean;
  verification_status: PublicVerificationStatusV2;
  school_name: string;
  certificate_type: string;
  category: string;
  serial_no: string;
  academic_year: string;
  /** Included ONLY when school configures `public_disclosure_mode = 'named_with_basis'` and allow-lists `recipient_name`. */
  recipient_name?: string;
  /** Included ONLY when school configures `public_disclosure_mode = 'named_with_basis'` and allow-lists `class_label`. */
  class_label?: string | null;
  is_duplicate_copy: boolean;
  issued_at: string | null;
  revoked_at: string | null;
  expires_at: string | null;
  superseded_by_serial: string | null;
  verified_at: string;
}

/**
 * Strictly minimum-disclosure public verification v2 projection (consumed by Module 1 — Website).
 * By default (`disclosure_mode = 'minimal'`), NO identifiable student data (including name or class)
 * is disclosed publicly. Schools must explicitly opt in via `named_with_basis` plus an approved basis
 * and field allow-list (`recipient_name`, `class_label`).
 * Always excludes DOB, guardian names, contact details, address, admission number, internal UUIDs,
 * revocation reasons, and private storage paths.
 */
export function toPublicVerificationV2Response(
  source: PublicVerificationV2Source,
  tamperFree: boolean,
): PublicVerificationV2Response {
  let verificationStatus: PublicVerificationStatusV2;
  if (!tamperFree) {
    verificationStatus = "tampered";
  } else if (source.verification_status === "cancelled") {
    verificationStatus = "cancelled";
  } else if (source.verification_status === "superseded") {
    verificationStatus = "superseded";
  } else if (source.verification_status === "expired") {
    verificationStatus = "expired";
  } else if (source.verification_status === "revoked") {
    verificationStatus = "revoked";
  } else {
    verificationStatus = "valid";
  }

  const mode: PublicDisclosureMode = source.public_disclosure_mode === "named_with_basis" ? "named_with_basis" : "minimal";
  const fields = mode === "named_with_basis" ? new Set<PublicDisclosureField>(source.public_disclosure_fields ?? []) : new Set<PublicDisclosureField>();

  const out: PublicVerificationV2Response = {
    contract_version: "2.0",
    disclosure_mode: mode,
    valid: verificationStatus === "valid" && tamperFree,
    tamper_free: tamperFree,
    verification_status: verificationStatus,
    school_name: source.school_name,
    certificate_type: source.type_code,
    category: source.category,
    serial_no: source.serial_no,
    academic_year: source.academic_year_label,
    is_duplicate_copy: source.is_duplicate_copy,
    issued_at: source.issued_at,
    revoked_at: source.revoked_at,
    expires_at: source.expires_at,
    superseded_by_serial: source.superseded_by_serial,
    verified_at: new Date().toISOString(),
  };

  if (tamperFree && fields.has("recipient_name") && source.canonical_snapshot.full_name) {
    out.recipient_name = String(source.canonical_snapshot.full_name);
  }
  if (tamperFree && fields.has("class_label")) {
    out.class_label = source.canonical_snapshot.class_label ? String(source.canonical_snapshot.class_label) : null;
  }

  return out;
}

const KNOWN_V2_PLACEHOLDERS = new Set([
  ...KNOWN_PLACEHOLDERS,
  "dob",
  "dob_words",
  "issue_date_words",
  "employee_code",
  "school_name",
  "duplicate_banner",
  "attendance_pct",
]);

/** Validates a v2 versioned template allowing extended non-executable placeholders and rejecting unsafe HTML/attributes. */
export function validateCertificateTemplateV2(body: string): string[] {
  const problems: string[] = [];
  for (const m of body.matchAll(/<\/?\s*([a-zA-Z][a-zA-Z0-9-]*)([^>]*)>/g)) {
    const tag = m[1]!.toLowerCase();
    if (!ALLOWED_TAGS.has(tag)) problems.push(`tag <${tag}> is not allowed`);
    else if (m[2]!.trim().replace(/\/$/, "").trim() !== "") problems.push(`attributes are not allowed on <${tag}>`);
  }
  if (/<\s*[^a-zA-Z/\s]/.test(body) || /<\s*!/.test(body)) problems.push("comments and malformed tags are not allowed");
  for (const m of body.matchAll(/\{\{\s*([^}]*?)\s*\}\}/g)) {
    if (!KNOWN_V2_PLACEHOLDERS.has(m[1]!)) problems.push(`unknown placeholder {{${m[1]}}}`);
  }
  return [...new Set(problems)];
}

export function renderCertificateTemplateV2(template: string, vars: Record<string, string | undefined>): string {
  return template.replace(/\{\{\s*([a-z0-9_]+)\s*\}\}/g, (_, key: string) => escapeHtml(vars[key] ?? ""));
}
