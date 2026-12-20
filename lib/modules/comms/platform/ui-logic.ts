/**
 * Pure helpers behind the Communications screens (no React, no I/O), so what the screens do is unit-tested.
 * The database stays the authority for every rule; these only help a person avoid a refusal and read one when it comes.
 */
export interface ApiFailure { status: number; code: string; message?: string }

const FRIENDLY: Record<string, string> = {
  unauthenticated: "Your session has expired. Please sign in again.",
  forbidden: "You are not allowed to do this. Some actions need a principal, and an emergency must be approved by a different principal from the one who raised it.",
  not_found: "That record was not found. It may have been removed or belongs to another school.",
  conflict: "That has already been done, or something changed while you were working. Reload and check the current state.",
  invalid_value: "One of the values was not accepted. Check the audience, the template, the date and the channels, then try again.",
  invalid_request: "Some fields are missing or in the wrong format.",
  tenant_required: "Choose which school you are working in, then try again.",
  server_error: "Something went wrong on our side. Nothing was changed. Try again in a moment.",
  network_error: "Could not reach the server. Check your connection and try again.",
  payload_too_large: "That request was too large.",
};
export function friendlyError(f: Partial<ApiFailure> | null | undefined, fallback = "That did not work. Nothing was changed."): string {
  if (!f) return fallback;
  return FRIENDLY[f.code ?? ""] ?? (f.status && f.status >= 500 ? FRIENDLY.server_error! : fallback);
}

export interface Paged<T> { rows: T[]; page: number; pages: number; total: number; from: number; to: number }
export function paginate<T>(all: readonly T[], page: number, size: number): Paged<T> {
  const total = all.length, pages = Math.max(1, Math.ceil(total / size)), p = Math.min(Math.max(1, Math.floor(page) || 1), pages);
  const start = (p - 1) * size;
  return { rows: all.slice(start, start + size), page: p, pages, total, from: total === 0 ? 0 : start + 1, to: Math.min(total, start + size) };
}
export function matchesQuery(row: Record<string, unknown>, query: string, fields: readonly string[]): boolean {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return true;
  const hay = fields.map((f) => String(row[f] ?? "")).join(" ").toLowerCase();
  return words.every((w) => hay.includes(w));
}

export type Tone = "success" | "warning" | "danger" | "neutral" | "info";
const TONES: Record<string, Tone> = {
  delivered: "success", read: "success", acknowledged: "success", sent: "info", queued: "neutral", claimed: "info", scheduled: "info", approved: "success", verified: "success", active: "success",
  failed: "danger", dead_letter: "danger", suppressed: "warning", cancelled: "neutral", draft: "neutral", retired: "neutral", pending: "warning", pending_approval: "warning", rejected: "danger",
  unverified: "warning", revoked: "danger", released: "success", critical: "danger",
};
export const toneFor = (s: string | null | undefined): Tone => TONES[s ?? ""] ?? "neutral";
const LABELS: Record<string, string> = { in_app: "In-app", sms: "SMS", whatsapp: "WhatsApp", dead_letter: "Dead letter", "all_guardians": "All guardians", class_guardians: "A class's guardians", all_staff: "All staff", staff_role: "Staff with a role" };
export const labelFor = (s: string | null | undefined): string => (s ? LABELS[s] ?? s.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase()) : "—");

/** Plain reasons a message was held back, for the delivery history. */
const REASONS: Record<string, string> = {
  opted_out: "The person opted out of this channel.", no_consent: "Promotional messages need the person's consent first.", contact_unverified: "There is no verified contact for this channel.",
  contact_revoked: "The contact was withdrawn.", no_contact: "There is no contact on file.", template_missing: "No approved template exists for this message.", quota_exceeded: "The school's daily limit for this channel was reached.",
  recipient_rate_limited: "This person already received ten messages on this channel today.", quiet_hours: "Held until quiet hours end.",
};
export const reasonText = (r: string | null | undefined): string => (r ? REASONS[r] ?? labelFor(r) : "");

export const CHANNELS = ["in_app", "email", "sms", "whatsapp", "push"] as const;
export const CAMPAIGN_CATEGORIES = ["service", "transactional", "promotional"] as const;
export type AudienceType = "all_guardians" | "class_guardians" | "all_staff" | "staff_role";
export const STAFF_ROLES = ["teacher", "admin_staff", "accountant", "principal", "librarian", "transport_manager", "driver"] as const;

export interface CampaignDraft { name: string; template_key: string; category: string; channels: string[]; audience_type: AudienceType; class_label: string; section: string; role: string; send_mode: "now" | "later"; send_at: string; variables: Record<string, string> }
export interface CampaignCheck { ok: boolean; errors: Record<string, string> }
/** What can be checked before sending. The database re-checks every rule; this only saves a round trip. */
export function checkCampaign(d: CampaignDraft, now: Date = new Date()): CampaignCheck {
  const errors: Record<string, string> = {};
  if (!d.name.trim()) errors.name = "Give the campaign a name.";
  if (!d.template_key) errors.template_key = "Choose a message.";
  if (d.channels.length === 0) errors.channels = "Choose at least one channel.";
  if (d.audience_type === "class_guardians" && !d.class_label.trim()) errors.class_label = "Enter the class.";
  if (d.audience_type === "staff_role" && !d.role) errors.role = "Choose a role.";
  if (d.send_mode === "later") {
    const t = Date.parse(d.send_at);
    if (!d.send_at || Number.isNaN(t)) errors.send_at = "Choose when to send.";
    else if (t < now.getTime() - 60_000) errors.send_at = "That time has passed.";
    else if (t > now.getTime() + 90 * 86_400_000) errors.send_at = "A campaign can be scheduled at most 90 days ahead.";
  }
  return { ok: Object.keys(errors).length === 0, errors };
}
export function audienceFilter(d: Pick<CampaignDraft, "audience_type" | "class_label" | "section" | "role">): Record<string, string> {
  if (d.audience_type === "class_guardians") return d.section.trim() ? { class_label: d.class_label.trim(), section: d.section.trim() } : { class_label: d.class_label.trim() };
  if (d.audience_type === "staff_role") return { role: d.role };
  return {};
}
/** `datetime-local` gives a time with no zone; the school works in India time. */
export const istToIso = (local: string): string => (local ? new Date(`${local}:00+05:30`).toISOString() : "");

/** The variables a template needs, taken from its own placeholder list, so a person fills exactly those. Money variables take rupees and are sent as paise. */
export const isMoneyVar = (k: string) => k.endsWith("_paise");
export const variablesToPayload = (keys: readonly string[], values: Record<string, string>): Record<string, string | number> =>
  Object.fromEntries(keys.map((k) => [k, isMoneyVar(k) ? Math.round(Number(values[k] ?? "") * 100) : (values[k] ?? "").trim()]));
export const missingVariables = (keys: readonly string[], values: Record<string, string>): string[] =>
  keys.filter((k) => (isMoneyVar(k) ? !Number.isFinite(Number(values[k])) || (values[k] ?? "").trim() === "" : (values[k] ?? "").trim() === ""));

export const pct = (n: number, d: number): string => (d > 0 ? `${Math.round((n / d) * 1000) / 10}%` : "—");
