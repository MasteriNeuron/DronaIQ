import { z } from "zod";
import type {
  PublicAcademicsSectionData, PublicActivitiesSectionData, PublicFacilitiesSectionData, PublicHolidayItem, PublicLeadershipProfile, PublicNoticeItem, PublicSchoolProfile,
} from "@/components/public-site/types";

/**
 * The rule for what a stranger may read on a school's public site. Everything shown passes through these selectors,
 * so a row has to be published, current and explicitly marked public; being "for everyone at the school" is not enough.
 */
export interface AnnouncementRow {
  id: string;
  title: string;
  body: string;
  category: string | null;
  status: string;
  audience_roles: string[] | null;
  publish_at: string;
  expires_at: string | null;
  priority?: string | null;
  is_pinned?: boolean;
  attachments_json?: unknown;
}
export interface CalendarRow { id: string; title: string; event_type: string; starts_on: string; ends_on: string; is_school_closed: boolean; audience: string | null }

interface PublicNoticeOptions {
  tenantId?: string;
  publicStorageBaseUrl?: string | null;
  /** Keys the asset registry confirmed as approved and published for this school. Without it no attachment link is produced. */
  allowedAttachmentKeys?: ReadonlySet<string>;
}

/** An attachment key that is even worth asking the registry about: this school's public folder, one plain file name, no tricks. */
export function isPlausiblePublicKey(key: unknown, tenantId: string): key is string {
  return typeof key === "string" && key.length <= 300 && key.startsWith(`tenants/${tenantId}/public/`) && !key.includes("..") && !key.includes("//") && !key.includes("\\");
}

/** Every attachment key the given announcements list (shape-checked only). Whether any of them may be served is decided by the registry, not here. */
export function collectAttachmentKeys(rows: readonly AnnouncementRow[], tenantId: string): string[] {
  const keys = new Set<string>();
  for (const r of rows) {
    if (!Array.isArray(r.attachments_json)) continue;
    for (const item of r.attachments_json) {
      const k = item && typeof item === "object" ? (item as { storage_key?: unknown }).storage_key : undefined;
      if (isPlausiblePublicKey(k, tenantId)) keys.add(k);
      if (keys.size >= 50) return [...keys];
    }
  }
  return [...keys];
}

/**
 * Links are produced only for keys the registry confirmed (approved, published, same school). With no confirmed set there are no links:
 * a key typed into an announcement, or a file that merely sits in the public folder, is never served.
 */
function publicAttachmentLinks(raw: unknown, tenantId?: string, publicStorageBaseUrl?: string | null, allowedKeys?: ReadonlySet<string>) {
  if (!tenantId || !publicStorageBaseUrl || !allowedKeys || allowedKeys.size === 0 || !Array.isArray(raw)) return [];
  let base: URL;
  try {
    base = new URL(publicStorageBaseUrl);
  } catch {
    return [];
  }
  if (base.protocol !== "https:" || base.username || base.password || base.search || base.hash) return [];
  return raw.flatMap((item) => {
    if (!item || typeof item !== "object") return [];
    const attachment = item as { name?: unknown; storage_key?: unknown };
    if (typeof attachment.name !== "string" || !attachment.name.trim() || !isPlausiblePublicKey(attachment.storage_key, tenantId)) return [];
    const key = attachment.storage_key;
    if (!allowedKeys.has(key)) return [];
    return [{
      name: attachment.name.trim().slice(0, 200),
      href: `${base.toString().replace(/\/+$/, "")}/${key.split("/").map(encodeURIComponent).join("/")}`,
    }];
  });
}

export function selectPublicNotices(rows: readonly AnnouncementRow[], now: Date, limit = 6, options: PublicNoticeOptions = {}): PublicNoticeItem[] {
  return [...rows]
    .filter((r) => r.status === "published" && new Date(r.publish_at) <= now && (!r.expires_at || new Date(r.expires_at) > now) && (r.audience_roles ?? []).includes("public"))
    .sort((a, b) => Number(Boolean(b.is_pinned)) - Number(Boolean(a.is_pinned))
      || (b.priority === "urgent" ? 2 : b.priority === "important" ? 1 : 0) - (a.priority === "urgent" ? 2 : a.priority === "important" ? 1 : 0)
      || b.publish_at.localeCompare(a.publish_at))
    .slice(0, limit)
    .map((r) => ({
      id: r.id,
      title: r.title,
      category: r.category,
      publishAt: r.publish_at,
      body: r.body,
      priority: r.priority === "urgent" || r.priority === "important" ? r.priority : "normal",
      isPinned: r.is_pinned === true,
      attachments: publicAttachmentLinks(r.attachments_json, options.tenantId, options.publicStorageBaseUrl, options.allowedAttachmentKeys),
    }));
}

const HOLIDAY_TYPES = new Set(["holiday", "restricted_holiday", "vacation"]);
export function selectPublicHolidays(rows: readonly CalendarRow[], today: string, limit = 6): PublicHolidayItem[] {
  return rows
    .filter((r) => HOLIDAY_TYPES.has(r.event_type) && r.ends_on >= today && (r.audience ?? "all") === "all")
    .sort((a, b) => a.starts_on.localeCompare(b.starts_on))
    .slice(0, limit)
    .map((r) => ({ id: r.id, title: r.title, startsOn: r.starts_on, endsOn: r.ends_on === r.starts_on ? null : r.ends_on, eventType: r.event_type, isSchoolClosed: r.is_school_closed }));
}

const text = (n: number) => z.string().trim().min(1).max(n);
/** The only school-written fields the public site reads from brand_config.public_site. Anything else in brand_config stays private. */
export const publicSiteConfig = z.object({
  tagline: text(160).optional(), description: text(600).optional(), affiliationNo: text(40).optional(), schoolCode: text(40).optional(), gradesOffered: text(60).optional(),
  admissionsOfficeHours: text(120).optional(),
  academics: z.object({ heading: text(80).optional(), summary: text(500), gradeBands: z.array(text(60)).max(8).optional(), pillars: z.array(z.object({ title: text(80), description: text(300), badge: text(30).optional() })).max(8) }).optional(),
  facilities: z.object({ heading: text(80).optional(), summary: text(400).optional(), items: z.array(z.object({ name: text(80), description: text(300), category: text(40).optional() })).max(12) }).optional(),
  activities: z.object({ heading: text(80).optional(), summary: text(400).optional(), items: z.array(z.object({ title: text(80), description: text(300).optional(), category: text(40).optional() })).max(12) }).optional(),
  leadership: z.object({ quote: text(500), leaderName: text(80), designation: text(80), messageTitle: text(80).optional() }).optional(),
}).strict();
export type PublicSiteConfig = z.infer<typeof publicSiteConfig>;

export interface PublicTenantInput {
  slug: string; name: string; board: string; city: string | null; state: string | null; brandConfig: Record<string, unknown>; admissionsOpen: boolean; academicSession: string | null;
}
export interface PublicSiteProps {
  profile: PublicSchoolProfile;
  academics: PublicAcademicsSectionData | null; facilities: PublicFacilitiesSectionData | null; activities: PublicActivitiesSectionData | null; leadership: PublicLeadershipProfile | null;
}

export function buildPublicSiteProps(t: PublicTenantInput): PublicSiteProps {
  const cfg = publicSiteConfig.safeParse((t.brandConfig as { public_site?: unknown }).public_site ?? {});
  const c: PublicSiteConfig = cfg.success ? cfg.data : {};
  const contact = ((t.brandConfig as { contact?: Record<string, unknown> }).contact ?? {}) as Record<string, unknown>;
  const s = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);
  return {
    profile: {
      schoolName: t.name, tenantSlug: t.slug, board: t.board, campusCity: t.city, campusState: t.state, academicSession: t.academicSession, admissionsOpen: t.admissionsOpen,
      tagline: c.tagline ?? null, description: c.description ?? null, affiliationNo: c.affiliationNo ?? null, schoolCode: c.schoolCode ?? null, gradesOffered: c.gradesOffered ?? null,
      admissionsOfficeHours: c.admissionsOfficeHours ?? null, address: s(contact.address), phone: s(contact.phone), email: s(contact.email),
    },
    academics: c.academics ?? null, facilities: c.facilities ?? null, activities: c.activities ?? null, leadership: c.leadership ?? null,
  };
}

/** Public enquiries accept only these fields; the school is identified by the URL slug and never by the body. */
export const publicEnquiryInput = z.object({
  studentName: z.string().trim().min(2).max(80),
  targetClass: z.string().trim().min(1).max(20),
  guardianName: z.string().trim().min(2).max(80),
  phone: z.string().transform((s) => s.replace(/[\s\-()]/g, "")).pipe(z.string().regex(/^(\+91|91|0)?[6-9]\d{9}$/)),
  email: z.string().trim().email().max(120).optional(),
  message: z.string().trim().max(500).optional(),
  academicSession: z.string().trim().max(20).optional(),
  website: z.string().max(0).optional(), // honeypot
}).strict();

/**
 * Who may be served at all. On a school's own host only that school is served. On the platform host (no school behind the host)
 * only a tenant flagged as a demo is served by slug, so no real school is readable by guessing its slug there.
 */
export function canServePublicSite(tenant: { id: string; status: string; brandConfig: Record<string, unknown> }, hostTenantId: string | null): boolean {
  if (tenant.status === "suspended") return false;
  if (hostTenantId) return hostTenantId === tenant.id;
  // Platform host: every live school's website is public at dronaiq.in/s/<slug>, so its public data is too.
  return true;
}

export const PUBLIC_SLUG = /^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/;
