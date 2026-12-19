import { call, type Rpc } from "@/lib/db/rpc";
import type { z } from "zod";
import type { createRevisionInput, rollbackInput, scheduleInput, redirectInput } from "./schemas";

export interface Actor { tenantId: string; userId: string }

/** Thin typed wrapper over the website-publishing functions of migration 063. Every rule lives in the database. */
export function createSitePublishingService(db: Rpc) {
  const a = (c: Actor) => ({ p_actor: c.userId, p_tenant: c.tenantId });
  return {
    createRevision: (c: Actor, i: z.infer<typeof createRevisionInput>) =>
      call<string>(db, "site_revision_create", { ...a(c), p_page: i.page_id, p_locale: i.locale, p_title: i.title, p_seo: i.seo, p_blocks: i.blocks, p_base: i.base_revision_id ?? null }),
    fromLive: (c: Actor, pageId: string, locale = "en") => call<string>(db, "site_revision_from_live", { ...a(c), p_page: pageId, p_locale: locale }),
    submit: (c: Actor, rev: string) => call<void>(db, "site_revision_submit", { ...a(c), p_rev: rev }),
    claim: (c: Actor, rev: string) => call<void>(db, "site_revision_claim", { ...a(c), p_rev: rev }),
    decide: (c: Actor, rev: string, decision: "approve" | "reject" | "changes", note?: string) =>
      call<void>(db, "site_revision_decide", { ...a(c), p_rev: rev, p_decision: decision, p_note: note ?? null }),
    publish: (c: Actor, rev: string) => call<void>(db, "site_revision_publish", { ...a(c), p_rev: rev, p_emergency: false, p_reason: null }),
    emergencyPublish: (c: Actor, rev: string, reason: string) => call<void>(db, "site_revision_publish", { ...a(c), p_rev: rev, p_emergency: true, p_reason: reason }),
    schedule: (c: Actor, rev: string, i: z.infer<typeof scheduleInput>) =>
      call<void>(db, "site_revision_schedule", { ...a(c), p_rev: rev, p_publish_at: i.publish_at, p_unpublish_at: i.unpublish_at ?? null }),
    cancelSchedule: (c: Actor, rev: string) => call<void>(db, "site_revision_cancel_schedule", { ...a(c), p_rev: rev }),
    unpublish: (c: Actor, page: string, locale: string, reason?: string) => call<void>(db, "site_page_unpublish", { ...a(c), p_page: page, p_locale: locale, p_reason: reason ?? null }),
    rollback: (c: Actor, page: string, i: z.infer<typeof rollbackInput>) =>
      call<string>(db, "site_page_rollback", { ...a(c), p_page: page, p_locale: i.locale, p_to_revision: i.to_revision_id, p_reason: i.reason }),
    renameSlug: (c: Actor, page: string, slug: string) => call<void>(db, "site_page_rename_slug", { ...a(c), p_page: page, p_new_slug: slug }),
    setRedirect: (c: Actor, i: z.infer<typeof redirectInput>) =>
      call<string>(db, "site_redirect_set", { ...a(c), p_from: i.from_path, p_to: i.to_path, p_status: i.status_code, p_active: i.active, p_reason: i.reason ?? null }),
    setWorkflow: (c: Actor, enforced: boolean) => call<void>(db, "site_set_workflow", { ...a(c), p_enforced: enforced }),
    requeueFailedEnquiries: (c: Actor, limit = 50) => call<number>(db, "site_enquiry_requeue_failed", { ...a(c), p_limit: limit }),
    runScheduled: (limit = 50) => call<{ published: number; expired: number }>(db, "site_run_scheduled", { p_limit: limit }),
    authoriseCircular: (c: Actor, announcement: string, publicUntil?: string | null) => call<string>(db, "site_circular_authorise", { ...a(c), p_announcement: announcement, p_public_until: publicUntil ?? null }),
    withdrawCircular: (c: Actor, announcement: string, reason: string) => call<void>(db, "site_circular_withdraw", { ...a(c), p_announcement: announcement, p_reason: reason }),
    approveDisclosure: (c: Actor, disclosure: string, documentPublic = false) => call<void>(db, "site_disclosure_approve", { ...a(c), p_disclosure: disclosure, p_document_public: documentPublic }),
    withdrawDisclosure: (c: Actor, disclosure: string, reason: string) => call<void>(db, "site_disclosure_withdraw", { ...a(c), p_disclosure: disclosure, p_reason: reason }),
    disclosureStatus: (c: Actor) => call<Record<string, unknown>>(db, "site_disclosure_status", a(c)),
    runPublicationExpiry: (limit = 100) => call<{ disclosures: number; circulars: number }>(db, "site_run_publication_expiry", { p_limit: limit }),
    publicCirculars: (tenantId: string, limit = 20, offset = 0) => call<unknown[]>(db, "site_public_circulars", { p_tenant: tenantId, p_limit: limit, p_offset: offset }),
    publicDisclosures: (tenantId: string) => call<unknown[]>(db, "site_public_disclosures", { p_tenant: tenantId }),
    sitemapRows: (tenantId: string) => call<Array<{ kind: string; path: string; lastmod: string | null }>>(db, "site_public_sitemap_entries", { p_tenant: tenantId, p_limit: 5000 }),
    publicDomain: async (tenantId: string) => { const r = await call<Array<{ slug: string; custom_domain: string | null; verified: boolean }>>(db, "site_public_domain", { p_tenant: tenantId }); return r[0] ?? null; },
    publicPage: (tenantId: string, slug: string, locale = "en") => call<unknown>(db, "site_public_page", { p_tenant: tenantId, p_slug: slug, p_locale: locale }),
  };
}
