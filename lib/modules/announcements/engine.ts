import type { AnnouncementAttachment, AnnouncementCategory, AnnouncementPriority, AnnouncementStatus } from "./schemas";

export interface AnnouncementRecord {
  id: string;
  tenant_id: string;
  circular_no?: string | null;
  title: string;
  title_hi?: string | null;
  body: string;
  body_hi?: string | null;
  category: AnnouncementCategory;
  priority: AnnouncementPriority;
  audience_roles: string[];
  target_tags: string[];
  attachments_json: AnnouncementAttachment[];
  requires_acknowledgement: boolean;
  is_pinned: boolean;
  publish_at: string;
  expires_at?: string | null;
  status: AnnouncementStatus;
  created_by?: string | null;
  created_at?: string;
  updated_at?: string;
}

export interface LocalizedAnnouncement extends AnnouncementRecord {
  locale_resolved: "en" | "hi";
  localized_title: string;
  localized_body: string;
}

/**
 * Resolves localized title & body for `en` or `hi` with automatic fallback to English
 * whenever Hindi fields are null, undefined, or blank.
 */
export function resolveLocalizedAnnouncement(
  row: AnnouncementRecord,
  locale: "en" | "hi" = "en",
): LocalizedAnnouncement {
  if (locale === "hi") {
    const hiTitle = row.title_hi?.trim();
    const hiBody = row.body_hi?.trim();
    return {
      ...row,
      locale_resolved: hiTitle || hiBody ? "hi" : "en",
      localized_title: hiTitle || row.title,
      localized_body: hiBody || row.body,
    };
  }
  return {
    ...row,
    locale_resolved: "en",
    localized_title: row.title,
    localized_body: row.body,
  };
}

/** Active visibility check: published, publish_at <= now, and not expired. */
export function isAnnouncementActive(row: Pick<AnnouncementRecord, "status" | "publish_at" | "expires_at">, now = new Date()): boolean {
  if (row.status !== "published") return false;
  const nowMs = now.getTime();
  if (Date.parse(row.publish_at) > nowMs) return false;
  if (row.expires_at && Date.parse(row.expires_at) <= nowMs) return false;
  return true;
}

/** Pinned-first, then publish_at descending. */
export function sortAnnouncements<T extends Pick<AnnouncementRecord, "is_pinned" | "publish_at">>(rows: readonly T[]): T[] {
  return [...rows].sort((a, b) => {
    if (a.is_pinned !== b.is_pinned) return a.is_pinned ? -1 : 1;
    return Date.parse(b.publish_at) - Date.parse(a.publish_at);
  });
}

export interface AnnouncementFilterOptions {
  category?: AnnouncementCategory;
  priority?: AnnouncementPriority;
  tag?: string;
  locale?: "en" | "hi";
  includeInactive?: boolean;
  now?: Date;
}

/** Pure filter + sort + localize pipeline (mirrors DB query semantics for deterministic unit testing). */
export function filterAndLocalizeAnnouncements(
  rows: readonly AnnouncementRecord[],
  opts: AnnouncementFilterOptions = {},
): LocalizedAnnouncement[] {
  const now = opts.now ?? new Date();
  const locale = opts.locale ?? "en";

  const filtered = rows.filter((r) => {
    if (!opts.includeInactive && !isAnnouncementActive(r, now)) return false;
    if (opts.category && r.category !== opts.category) return false;
    if (opts.priority && r.priority !== opts.priority) return false;
    if (opts.tag && !r.target_tags.includes(opts.tag)) return false;
    return true;
  });

  return sortAnnouncements(filtered).map((r) => resolveLocalizedAnnouncement(r, locale));
}
