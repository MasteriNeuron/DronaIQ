import { istToday } from "@/lib/admin/format";
export interface ApiErrorPayload {
  error?: string;
  message?: string;
  code?: string;
  details?: unknown;
}

export class SiteApiError extends Error {
  readonly status: number;
  readonly code?: string;
  constructor(message: string, status: number, code?: string) {
    super(message);
    this.name = "SiteApiError";
    this.status = status;
    this.code = code;
  }
}

export async function siteFetch<T>(url: string, init?: RequestInit): Promise<T> {
  const headers = new Headers(init?.headers);
  if (init?.body && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }
  const res = await fetch(url, { ...init, headers, credentials: "same-origin" });
  const text = await res.text();
  let data: unknown = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = { message: text };
    }
  }
  if (!res.ok) {
    const err = (data ?? {}) as ApiErrorPayload;
    const msg =
      (typeof err.message === "string" && err.message) ||
      (typeof err.error === "string" && err.error) ||
      `Request failed (${res.status})`;
    throw new SiteApiError(msg, res.status, typeof err.code === "string" ? err.code : undefined);
  }
  return data as T;
}

export function isPrincipal(role: string): boolean {
  return role === "principal" || role === "super_admin";
}

export function formatBytes(bytes: number | null | undefined): string {
  if (bytes == null || !Number.isFinite(bytes) || bytes < 0) return "—";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function formatDateTime(iso: string | null | undefined): string {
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

export function formatDate(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso.length === 10 ? `${iso}T00:00:00Z` : iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

export function formatDurationSeconds(seconds: number | null | undefined): string {
  if (seconds == null || !Number.isFinite(seconds) || seconds < 0) return "None waiting";
  if (seconds < 60) return `${Math.round(seconds)}s`;
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m ${Math.round(seconds % 60)}s`;
  const hrs = Math.floor(seconds / 3600);
  const mins = Math.floor((seconds % 3600) / 60);
  return `${hrs}h ${mins}m`;
}

export function isoDateOffset(daysAgo: number): string {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() - daysAgo);
  return istToday(d.getTime());
}

export function validateDateRange(from: string, to: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to)) {
    return "Dates must use YYYY-MM-DD format.";
  }
  const f = Date.parse(`${from}T00:00:00Z`);
  const t = Date.parse(`${to}T00:00:00Z`);
  if (Number.isNaN(f) || Number.isNaN(t)) return "Invalid date value.";
  if (t < f) return "End date cannot be earlier than start date.";
  const diffDays = Math.round((t - f) / 86_400_000);
  if (diffDays > 366) return "Date range cannot exceed 366 days.";
  return null;
}

/* ── Domain Types ── */

export type DomainStatus =
  | "pending_verification"
  | "verified"
  | "tls_pending"
  | "active"
  | "tls_failed"
  | "suspended"
  | "expired"
  | "removed";

export interface SiteDomain {
  id: string;
  hostname: string;
  status: DomainStatus;
  is_primary: boolean;
  verified_at: string | null;
  activated_at: string | null;
  tls_expires_at: string | null;
  renewal_due: boolean;
  last_checked_at: string | null;
  last_error: string | null;
  expires_at: string | null;
  txt_name?: string | null;
  txt_value?: string | null;
}

export interface SiteDomainEvent {
  seq: number;
  from: string | null;
  to: string;
  reason: string | null;
  at: string;
}

export interface RegisterDomainResponse {
  id: string;
  hostname: string;
  status: DomainStatus;
  txt_name: string;
  txt_value: string;
  expires_at: string;
}

/* ── Analytics Types ── */

export type AnalyticsMode = "off" | "aggregate_only" | "consent_required";
export type AnalyticsDimension = "page" | "referrer" | "campaign" | "event" | "device";

export interface AnalyticsSettings {
  mode: AnalyticsMode;
  retention_days: number;
}

export interface AnalyticsDayRow {
  day: string;
  page_views: number;
  visitors: number;
  events: number;
}

export interface AnalyticsSummary {
  mode: AnalyticsMode;
  totals: {
    page_views: number;
    visitors: number;
    events: number;
  };
  by_day: AnalyticsDayRow[];
  note: string;
}

export interface AnalyticsTopItem {
  value: string;
  hits: number;
}

/* ── Forms, Campaigns & Enquiries Types ── */

export type FormFieldType = "text" | "phone" | "email" | "select" | "textarea" | "checkbox" | "date";
export type FormPurpose = "admission_enquiry" | "application";
export type ConsentKind = "data_processing" | "marketing" | "communication";
export type CampaignChannel = "search" | "social" | "email" | "offline" | "referral" | "other";

export interface FormFieldDef {
  key: string;
  label: string;
  type: FormFieldType;
  required?: boolean;
  max?: number;
  pattern?: string;
  options?: string[];
}

export interface ConsentStatementDef {
  kind: ConsentKind;
  required: boolean;
  text: string;
  version?: string;
}

export interface SiteFormVersion {
  id: string;
  version: number;
  schema: { fields: FormFieldDef[] };
  consents: ConsentStatementDef[];
}

export interface SiteFormItem {
  id: string;
  form_key: string;
  name: string;
  purpose: FormPurpose;
  status: "active" | "retired";
  published_version: number | null;
  draft: SiteFormVersion | null;
  published: SiteFormVersion | null;
}

export interface SiteCampaignItem {
  id: string;
  key: string;
  name: string;
  channel: CampaignChannel;
  active: boolean;
  starts_on: string | null;
  ends_on: string | null;
}

export interface AttributionReport {
  total: number;
  by_source: Array<{
    source: string;
    medium: string;
    total: number;
    delivered: number;
    queued: number;
    failed: number;
  }>;
  by_campaign: Array<{
    campaign: string;
    name: string;
    channel: string;
    total: number;
    delivered: number;
  }>;
  unregistered_campaigns: number;
  rejected: Record<string, number>;
}

export interface EnquiryHealth {
  last_30_days: Record<string, number>;
  oldest_queued_seconds: number | null;
  dead_lettered_events: number;
  rejected_7_days: Record<string, number>;
}

export interface AuditedSubmission {
  id: string;
  form_key: string;
  form_version: number;
  status: string;
  attempts: number;
  last_error: string | null;
  created_at: string;
  utm: Record<string, string>;
  attribution: Record<string, string>;
  campaign_id: string | null;
  lead_id: string | null;
  fields: Record<string, unknown> | null;
  purged: boolean;
  consents: Array<{
    kind: string;
    granted: boolean;
    text_version: string | null;
    text_hash: string | null;
    recorded_at: string;
  }>;
}

/* ── Assets & Cutover Types ── */

export type AssetVisibility =
  | "private"
  | "internal"
  | "pending_publication"
  | "approved_public"
  | "archived"
  | "rejected";

export interface SiteAssetItem {
  id: string;
  category: string;
  safe_filename?: string;
  storage_key?: string;
  mime_type: string;
  declared_size?: number;
  byte_size: number | null;
  width: number | null;
  height: number | null;
  alt_text: string | null;
  caption?: string | null;
  visibility: AssetVisibility;
  processing_status: string;
  processing_error?: string | null;
  scan_status: string;
  contains_students: boolean;
  consent_state: string;
  public_ready: boolean;
  duplicate_of?: string | null;
  replaced_by?: string | null;
  created_at: string;
  version?: number;
}

export interface AssetUsageRef {
  kind: string;
  page_slug: string;
  usage: string;
  broken: boolean;
  since: string;
}

export interface AssetDeletePreview {
  can_delete: boolean;
  blocked_by: string[];
  references: number;
  visibility: AssetVisibility;
  has_public_copy: boolean;
}

export interface LegacyCutoverInventory {
  media: Array<{ source: string; id: string; key: string }>;
  announcements: Array<{ source: string; id: string; key: string }>;
  logo_needs_reupload: string | null;
}

export interface LegacyCutoverRun {
  id: string;
  state: "planned" | "executing" | "verified" | "cancelled" | "rolled_back";
  objects: number;
  planned_at: string;
  executed_at: string | null;
  verified_at: string | null;
  rolled_back_at: string | null;
  last_error: string | null;
}

export interface LegacyCutoverResponse {
  inventory: LegacyCutoverInventory;
  status: {
    exposed_now: number;
    runs: LegacyCutoverRun[];
  };
}

/* ── Publishing Types ── */

export type RevisionState =
  | "draft"
  | "submitted"
  | "in_review"
  | "changes_requested"
  | "rejected"
  | "approved"
  | "scheduled"
  | "published"
  | "superseded"
  | "unpublished"
  | "archived";

export interface SitePageRow {
  id: string;
  slug: string;
  title: string;
  status: string;
  updated_at: string;
}

export interface SiteRevisionRow {
  id: string;
  page_id: string;
  locale: string;
  revision_no: number;
  state: RevisionState;
  title: string;
  created_at: string;
  submitted_at: string | null;
  reviewed_at: string | null;
  review_note: string | null;
  self_approved: boolean;
  scheduled_publish_at: string | null;
  scheduled_unpublish_at: string | null;
  published_at: string | null;
  emergency: boolean;
}

export interface SiteRedirectRow {
  id: string;
  from_path: string;
  to_path: string;
  status_code: number;
  active: boolean;
  reason: string | null;
  created_at: string;
}

export interface CircularPublishRow {
  id: string;
  title: string;
  category: string | null;
  status: string;
  audience_roles: string[];
  publish_at: string | null;
  expires_at: string | null;
  public_slug: string | null;
  authorised_at: string | null;
  public_until: string | null;
  withdrawn_at: string | null;
}

export interface DisclosurePublishRow {
  id: string;
  section: string;
  item_key: string;
  label: string;
  value: string | null;
  document_url: string | null;
  expiry_date: string | null;
  is_public: boolean;
  pub_state: "approved" | "withdrawn" | null;
  document_public: boolean;
  approved_at: string | null;
}

export interface DisclosureStatusSummary {
  owner_of_required_list: string;
  items: number;
  live: number;
  awaiting_approval: number;
  expired: number;
  withdrawn: number;
}
