/**
 * Module 28 contract, version 1.1.0 (1.1.0 = the independent-audit remediation: attribution by date, complementary suppression, school-visible trust access trail, opt-in banded peer benchmark; all additive, see docs/MODULE_28_MULTICAMPUS_FINAL_REPORT.md). This is what other modules may depend on; anything not exported here is internal.
 *
 * The school (tenant) stays the ownership boundary. A campus is a branch of ONE school. Other modules keep their free-text
 * `campus_code` columns for now: `resolveCampusCode` maps them to a campus without rewriting any data, and
 * `campus_legacy_code_audit_v1` lists the codes that do not resolve yet. Replacing the column with a campus id is the
 * central integration phase's job, not this module's.
 *
 * Pure: no server-only import, so every module (and every test) can use it.
 */
export const MULTICAMPUS_CONTRACT_VERSION = "1.1.0" as const;
/** The shape of the domain events did not change in 1.1.0, so they still carry the version they were introduced with. */
export const MULTICAMPUS_EVENT_CONTRACT_VERSION = "1.0.0" as const;

export type CampusStatus = "draft" | "active" | "suspended" | "closed";

/** How far one membership reaches across the campuses of its school. */
export type CampusMode =
  | "school_wide"   // explicit '*' marker, or no campus rows while the school is not strict (today's behaviour)
  | "scoped"        // only the listed campuses
  | "unresolved"    // only a legacy free-text campus label: nothing until an admin maps it (fails closed)
  | "none"          // not a member, or strict scope without an explicit campus
  | "self_only";    // parent or student: not campus-scoped staff, so never allowed campus-bound staff data

export interface CampusAccess {
  mode: CampusMode;
  role?: string;
  reason?: string;
  campus_ids: string[];
  suspended_ids: string[];
  /** Campus-specific designation (RBAC v2 narrowing) by campus id. */
  designations?: Record<string, string>;
}

export const CAMPUS_EVENTS = ["campus.created", "campus.status_changed", "campus.staff_reassigned", "campus.student_transferred"] as const;
export type CampusEventType = (typeof CAMPUS_EVENTS)[number];

/** Every event payload carries `contract` so a consumer can refuse a version it does not know. */
export interface CampusEventPayloads {
  "campus.created": { campus_id: string; code: string; contract: string };
  "campus.status_changed": { campus_id: string; from: CampusStatus; to: CampusStatus; contract: string };
  "campus.staff_reassigned": { membership_id: string; from_campus_id: string; to_campus_id: string; contract: string };
  "campus.student_transferred": { student_id: string; from_campus_id: string; to_campus_id: string; effective_on: string; contract: string };
}

export const TRUST_LEVELS = ["school_summary", "campus_summary"] as const;
export type TrustLevel = (typeof TRUST_LEVELS)[number];
export const BENCHMARK_METRICS = ["seat_utilization_pct", "attendance_rate_pct", "collection_rate_pct", "students_per_staff"] as const;
export type BenchmarkMetric = (typeof BENCHMARK_METRICS)[number];

/** Smallest group a trust report may show. The trust can raise it (never below this floor). */
export const MIN_GROUP_SIZE_FLOOR = 5;

export const normaliseLegacyCampusCode = (v: string | null | undefined): string => (v ?? "").trim().toLowerCase();

export interface CampusRef { id: string; code: string; status: CampusStatus; is_primary: boolean }

/**
 * Same resolution order as the database function `campus_resolve_code_v1`: exact campus code, then alias, then '' = the primary
 * campus. Unknown text is never guessed: it returns null so the caller can surface it.
 */
export function resolveCampusCode(code: string | null | undefined, campuses: readonly CampusRef[], aliases: Readonly<Record<string, string>> = {}): string | null {
  const c = normaliseLegacyCampusCode(code);
  const open = campuses.filter((x) => x.status !== "closed");
  const exact = open.find((x) => x.code === c);
  if (exact) return exact.id;
  if (c && aliases[c]) return aliases[c]!;
  if (c === "") return open.find((x) => x.is_primary)?.id ?? null;
  return null;
}
