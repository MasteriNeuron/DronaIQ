import { ApiError } from "@/lib/api/errors";
import type { CertificateType } from "./schemas";

export const REQUEST_STATUSES = [
  "draft",
  "submitted",
  "under_review",
  "awaiting_clearance",
  "changes_requested",
  "on_hold",
  "approved",
  "generated",
  "signed",
  "issued",
  "rejected",
  "cancelled",
  "expired",
] as const;

export type RequestStatus = (typeof REQUEST_STATUSES)[number];

export const CERTIFICATE_CATEGORIES = [
  "student",
  "financial",
  "achievement",
  "staff",
  "institutional",
] as const;

export type CertificateCategory = (typeof CERTIFICATE_CATEGORIES)[number];

/** Explicit lifecycle transition map. Any edge omitted here is rejected server-side. */
export const REQUEST_TRANSITIONS: Readonly<Record<RequestStatus, readonly RequestStatus[]>> = {
  draft: ["submitted", "cancelled"],
  submitted: ["under_review", "changes_requested", "on_hold", "rejected", "cancelled"],
  under_review: ["awaiting_clearance", "approved", "changes_requested", "on_hold", "rejected", "cancelled"],
  awaiting_clearance: ["under_review", "approved", "on_hold", "changes_requested", "rejected", "cancelled"],
  changes_requested: ["submitted", "under_review", "cancelled", "expired"],
  on_hold: ["under_review", "awaiting_clearance", "approved", "rejected", "cancelled", "expired"],
  approved: ["generated", "on_hold", "cancelled"],
  generated: ["signed", "issued", "on_hold", "cancelled"],
  signed: ["issued", "cancelled"],
  issued: ["cancelled"],
  rejected: [],
  cancelled: [],
  expired: [],
};

export function isValidTransition(from: RequestStatus, to: RequestStatus): boolean {
  return REQUEST_TRANSITIONS[from]?.includes(to) ?? false;
}

export function assertValidTransition(from: RequestStatus, to: RequestStatus): void {
  if (!isValidTransition(from, to)) {
    throw new ApiError(409, "invalid_transition", `Cannot transition certificate request from ${from} to ${to}`);
  }
}

export interface MakerCheckerInput {
  requiresMakerChecker: boolean;
  requestedByUserId: string;
  actorUserId: string;
  actorRole: string;
  overrideReason?: string | null;
}

/**
 * Enforces maker-checker separation: a requester cannot approve their own certificate request
 * when policy requires maker-checker separation.
 */
export function assertMakerChecker(input: MakerCheckerInput): void {
  if (!input.requiresMakerChecker) return;
  if (input.requestedByUserId === input.actorUserId) {
    throw new ApiError(
      403,
      "self_approval_forbidden",
      "Maker-checker policy prohibits approving a certificate request you created or submitted.",
    );
  }
}

/** Roles allowed to perform each lifecycle transition target. */
export function assertTransitionRole(to: RequestStatus, role: string, isRequester: boolean): void {
  const adminRoles = new Set(["super_admin", "principal", "admin_staff"]);
  const approverRoles = new Set(["super_admin", "principal"]);

  switch (to) {
    case "submitted":
      if (adminRoles.has(role) || isRequester) return;
      throw new ApiError(403, "forbidden", "Only the requester or office staff may submit a request");
    case "cancelled":
      if (adminRoles.has(role) || isRequester) return;
      throw new ApiError(403, "forbidden", "Not authorised to cancel this certificate request");
    case "under_review":
    case "awaiting_clearance":
    case "changes_requested":
    case "on_hold":
    case "generated":
    case "expired":
      if (adminRoles.has(role)) return;
      throw new ApiError(403, "forbidden", `Role ${role} cannot transition request to ${to}`);
    case "approved":
    case "rejected":
    case "signed":
    case "issued":
      if (approverRoles.has(role)) return;
      throw new ApiError(403, "forbidden", `Principal approval required to transition request to ${to}`);
    case "draft":
      throw new ApiError(409, "invalid_transition", "Requests cannot transition back to draft");
  }
}

/** Maps configurable type codes to the backwards-compatible 023 issued_certificates.certificate_type enum. */
export function toBaseCertificateType(typeCode: string): CertificateType {
  switch (typeCode) {
    case "tc":
    case "slc":
      return "tc";
    case "bonafide":
      return "bonafide";
    case "character":
    case "conduct":
      return "character";
    case "migration":
      return "migration";
    case "achievement":
    case "participation":
    case "merit":
    case "competition":
    case "sports":
      return "achievement";
    default:
      return "study";
  }
}

/** Computes a default SLA due date based on certificate category. */
export function defaultDueAt(category: CertificateCategory, from: Date = new Date()): string {
  const days = category === "student" ? 5 : category === "financial" ? 3 : 7;
  return new Date(from.getTime() + days * 24 * 60 * 60 * 1000).toISOString();
}
