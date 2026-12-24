import { MIN_GROUP_SIZE_FLOOR, type CampusAccess, type CampusMode } from "@/lib/modules/multicampus/contract";

export type McTone = "navy" | "gold" | "teal" | "amber" | "coral" | "blue" | "neutral";

export function campusStatusTone(status: string | null | undefined): McTone {
  switch ((status ?? "").toLowerCase()) {
    case "active":
    case "approved":
      return "teal";
    case "draft":
    case "proposed":
    case "pending":
      return "amber";
    case "suspended":
    case "rejected":
    case "revoked":
    case "closed":
      return "coral";
    default:
      return "neutral";
  }
}

export function describeCampusMode(access: CampusAccess): {
  label: string;
  tone: McTone;
  isException: boolean;
  explanation: string;
} {
  const mode: CampusMode = access.mode;
  switch (mode) {
    case "school_wide":
      return {
        label: "School-wide scope",
        tone: "gold",
        isException: false,
        explanation: "Authorized to view and administer all campuses of this school (including unattributed legacy rows).",
      };
    case "scoped":
      return {
        label: `Campus-scoped (${access.campus_ids.length})`,
        tone: "blue",
        isException: false,
        explanation:
          access.suspended_ids.length > 0
            ? `Scoped to ${access.campus_ids.length} campus(es); ${access.suspended_ids.length} currently suspended (read-only).`
            : `Scoped strictly to ${access.campus_ids.length} assigned campus(es). Other campuses are hidden server-side.`,
      };
    case "unresolved":
      return {
        label: "Unresolved legacy campus",
        tone: "coral",
        isException: true,
        explanation:
          "Your membership carries an unmapped legacy campus label. Access fails closed until a school-wide principal maps the legacy scope.",
      };
    case "none":
      return {
        label: "Unassigned campus (strict)",
        tone: "coral",
        isException: true,
        explanation:
          "Strict campus scoping is active and no campus is assigned to your membership. Request campus assignment from a school-wide principal.",
      };
    case "self_only":
      return {
        label: "Self-only (non-staff)",
        tone: "neutral",
        isException: true,
        explanation: "Parent and student memberships cannot access campus-bound staff administration data.",
      };
  }
}

export function formatMcDate(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });
}

export function formatMcDateTime(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

/**
 * Verifies a trust-level report payload honours the M28 privacy boundary:
 * aggregate metrics only (min_group_size >= 5) and zero raw student-level PII fields.
 */
export function isAggregateTrustReportSafe(report: unknown): boolean {
  if (!report || typeof report !== "object") return false;
  const obj = report as Record<string, unknown>;
  const minGroup = typeof obj.min_group_size === "number" ? obj.min_group_size : MIN_GROUP_SIZE_FLOOR;
  if (minGroup < MIN_GROUP_SIZE_FLOOR) return false;
  const serialized = JSON.stringify(obj);
  const forbiddenKeys = [
    '"student_name"',
    '"guardian_phone"',
    '"admission_no"',
    '"date_of_birth"',
    '"aadhaar"',
    '"email"',
  ];
  return !forbiddenKeys.some((k) => serialized.includes(k));
}

export function safeM28Error(err: unknown): string {
  if (err && typeof err === "object" && "code" in err) {
    const code = String((err as { code?: unknown }).code ?? "");
    if (code === "42501") {
      return "Access denied: your school role, campus scope, or trust role does not authorize this operation.";
    }
    if (code === "P0404") return "Record not found within your authorized school or campus scope.";
    if (code === "P0409" || code === "23505") {
      return "Conflict: duplicate code/link or state transition is not permitted.";
    }
    if (code === "22023" || code === "23514") {
      return "Validation error: check required identifiers, code format, and policy limits.";
    }
  }
  return "Operation could not be completed. Check your permissions and input values.";
}
