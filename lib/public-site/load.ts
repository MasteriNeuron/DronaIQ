import "server-only";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { createAdminClient } from "@/lib/supabase/admin";
import { isEntitlementActive } from "@/lib/tenant/resolver";
import { supabaseTenantStore } from "@/lib/tenant/store";
import { findServablePublicTenant } from "./tenant";
import type { PublicHolidayItem, PublicNoticeItem } from "@/components/public-site/types";
import { buildPublicSiteProps, collectAttachmentKeys, selectPublicHolidays, selectPublicNotices, type AnnouncementRow, type CalendarRow, type PublicSiteProps } from "./data";

export interface LoadedPublicSite extends PublicSiteProps { notices: PublicNoticeItem[]; holidays: PublicHolidayItem[] }

/**
 * Loads a school's public microsite by slug. Missing and suspended schools are a 404, and so is a school whose own host
 * says it is somebody else. Only public-marked, published notices and upcoming holidays are read.
 */
export async function loadPublicSite(tenantSlug: string, now: Date = new Date()): Promise<LoadedPublicSite> {
  const site = await loadPublicSiteOrNull(tenantSlug, now);
  if (!site) notFound();
  return site;
}

/** Same as loadPublicSite, but a school that cannot be served is null instead of a 404, so a caller can show something honest in its place. */
export async function loadPublicSiteOrNull(tenantSlug: string, now: Date = new Date()): Promise<LoadedPublicSite | null> {
  const tenant = await findServablePublicTenant(tenantSlug, (await headers()).get("host"));
  if (!tenant) return null;

  const db = createAdminClient();
  const today = new Date(now.getTime() + 5.5 * 3600_000).toISOString().slice(0, 10);
  const [ents, ann, cal, sess] = await Promise.all([
    supabaseTenantStore.listEntitlements(tenant.id),
    db.from("school_announcements").select("id, title, body, category, status, audience_roles, publish_at, expires_at, priority, is_pinned, attachments_json").eq("tenant_id", tenant.id).eq("status", "published").contains("audience_roles", ["public"]).lte("publish_at", now.toISOString()).order("is_pinned", { ascending: false }).order("publish_at", { ascending: false }).limit(20),
    db.from("school_calendar_events").select("id, title, event_type, starts_on, ends_on, is_school_closed, audience").eq("tenant_id", tenant.id).gte("ends_on", today).order("starts_on", { ascending: true }).limit(30),
    db.from("academic_sessions").select("name").eq("tenant_id", tenant.id).eq("is_active", true).maybeSingle(),
  ]);
  // attachment links come only from the asset registry; if it cannot be asked, there are no links (fail closed)
  const annRows = (ann.data ?? []) as AnnouncementRow[];
  const attachmentKeys = collectAttachmentKeys(annRows, tenant.id);
  let allowedAttachmentKeys = new Set<string>();
  if (attachmentKeys.length > 0) {
    const reg = await db.rpc("site_public_attachments", { p_tenant: tenant.id, p_keys: attachmentKeys });
    if (!reg.error) allowedAttachmentKeys = new Set(((reg.data ?? []) as Array<{ public_key: string }>).map((r) => r.public_key));
  }
  const entitlement = ents.find((e) => e.pluginKey === "admission_crm");
  const base = buildPublicSiteProps({
    slug: tenant.slug, name: tenant.name, board: tenant.board, city: tenant.city, state: tenant.state, brandConfig: tenant.brandConfig,
    admissionsOpen: isEntitlementActive(entitlement, now), academicSession: (sess.data?.name as string | undefined) ?? null,
  });
  return {
    ...base,
    // the selectors re-check status, time window and audience, so a bad query could still not publish a draft or a private notice
    notices: selectPublicNotices(annRows, now, 6, {
      tenantId: tenant.id,
      publicStorageBaseUrl: process.env.S3_PUBLIC_BASE_URL,
      allowedAttachmentKeys,
    }),
    holidays: selectPublicHolidays((cal.data ?? []) as CalendarRow[], today),
  };
}
