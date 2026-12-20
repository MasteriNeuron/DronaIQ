import { DOC_MAX_BYTES, DOC_MIME_TYPES } from "@/lib/modules/documents/schemas";

export const CATEGORY_LABELS: Record<string, string> = {
  identity: "Identity", academic: "Academic", medical: "Medical", transfer: "Transfer", fee: "Fee", certificate: "Certificate", hr: "HR", procurement: "Procurement",
  asset: "Asset", library: "Library", legal: "Legal", general: "General",
};
export const VISIBILITY_LABELS: Record<string, string> = {
  private: "Only me and the principal", office: "School office", subject: "The person it is about", guardian: "The student and their guardians",
};
export const REQUEST_STATUS_LABELS: Record<string, string> = {
  draft: "Draft", submitted: "Submitted", under_review: "Under review", awaiting_clearance: "Awaiting no-dues", changes_requested: "Changes requested", on_hold: "On hold",
  approved: "Approved", generated: "Generated", signed: "Signed", issued: "Issued", rejected: "Rejected", cancelled: "Cancelled", expired: "Expired",
};
export const CLEARANCE_STATUS_LABELS: Record<string, string> = { pending: "Pending", cleared: "Cleared", disputed: "Disputed", waived: "Waived", not_applicable: "Not applicable" };
export const DEPARTMENT_LABELS: Record<string, string> = { fees: "Fees", library: "Library", transport: "Transport", hostel: "Hostel", other: "Other" };
/** Departments whose clearance is checked against the other module's records today. The rest are decided by hand until those modules are connected. */
export const AUTO_CLEARANCE_DEPARTMENTS = new Set(["fees", "library"]);

export type Tone = "ok" | "warn" | "bad" | "neutral";

export function formatBytes(n: number): string {
  if (!Number.isFinite(n) || n < 0) return "—";
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(n < 10240 ? 1 : 0)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

/** Days between today (school's calendar day, passed in) and an expiry date; negative when past. */
export function daysUntil(expiresOn: string | null | undefined, today: string): number | null {
  if (!expiresOn) return null;
  const a = Date.parse(`${expiresOn.slice(0, 10)}T00:00:00Z`), b = Date.parse(`${today.slice(0, 10)}T00:00:00Z`);
  return Number.isNaN(a) || Number.isNaN(b) ? null : Math.round((a - b) / 86_400_000);
}
export function expiryBadge(expiresOn: string | null | undefined, today: string): { label: string; tone: Tone } | null {
  const d = daysUntil(expiresOn, today);
  if (d === null) return null;
  if (d < 0) return { label: `Expired ${-d} day${d === -1 ? "" : "s"} ago`, tone: "bad" };
  if (d === 0) return { label: "Expires today", tone: "bad" };
  if (d <= 7) return { label: `Expires in ${d} day${d === 1 ? "" : "s"}`, tone: "bad" };
  if (d <= 30) return { label: `Expires in ${d} days`, tone: "warn" };
  return { label: `Expires ${expiresOn!.slice(0, 10)}`, tone: "neutral" };
}

export const todayInIndia = (now = new Date()) => new Date(now.getTime() + 5.5 * 3_600_000).toISOString().slice(0, 10);

/** Checked in the browser before anything is sent; the server checks again, including the file's real contents. */
export function validateUploadFile(file: { name: string; size: number; type: string }): string | null {
  if (!(DOC_MIME_TYPES as readonly string[]).includes(file.type)) return "Choose a PDF, PNG, JPEG or WebP file.";
  if (file.size <= 0) return "That file is empty.";
  if (file.size > DOC_MAX_BYTES) return `That file is ${formatBytes(file.size)}. The limit is ${formatBytes(DOC_MAX_BYTES)}.`;
  return null;
}

export async function sha256Hex(data: ArrayBuffer): Promise<string> {
  const d = await crypto.subtle.digest("SHA-256", data);
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

const ERRORS: Record<string, string> = {
  not_found: "That document is not available to you, or no longer exists.", forbidden: "You do not have permission to do that.", conflict: "Someone else changed this at the same time. Reload and try again.",
  upload_rejected: "The uploaded file did not match what you selected, so it was discarded. Try again.", storage_unconfigured: "Document storage is not set up for this school yet.",
  invalid_value: "One of the values is not allowed.", invalid_request: "Check the highlighted fields.", unauthenticated: "Your session has ended. Sign in again.",
  recipient_not_authorized: "That person cannot read this document. Share it with them first.", server_error: "Something went wrong on our side. Try again in a moment.",
  student_not_eligible: "Not eligible", invalid_transition: "Not ready for that step", missing_required_fields: "Details are missing",
};
export const friendlyError = (code: string | undefined, fallback = "Something went wrong.") => (code && ERRORS[code]) || fallback;

export const ATTACHMENT_REASONS: Record<string, string> = {
  expired: "This link has expired.", revoked: "The sender withdrew this link.", used_up: "This link has been opened the maximum number of times.",
  access_withdrawn: "You no longer have access to this document.", not_found: "This link is not valid for your account.",
};

export const DOC_TABS_OFFICE = ["overview", "library", "certificates", "audit"] as const;
export type DocTab = (typeof DOC_TABS_OFFICE)[number];
export const parseTab = (v: string | null | undefined, allowed: readonly DocTab[]): DocTab => (allowed.find((t) => t === v) ?? allowed[0]!);

/** Statuses a principal can still act on from the certificates list. */
export function nextCertificateActions(status: string, role: string): ("approve" | "issue" | "request_clearances" | "reject" | "cancel")[] {
  const office = ["super_admin", "principal", "admin_staff"].includes(role), principal = ["super_admin", "principal"].includes(role);
  const out: ("approve" | "issue" | "request_clearances" | "reject" | "cancel")[] = [];
  if (office && ["submitted", "under_review", "changes_requested", "on_hold"].includes(status)) out.push("request_clearances");
  if (principal && ["under_review", "submitted", "awaiting_clearance"].includes(status)) out.push("approve");
  if (principal && ["approved", "generated", "signed"].includes(status)) out.push("issue");
  if (office && !["issued", "rejected", "cancelled", "expired"].includes(status)) out.push("cancel");
  return out;
}
