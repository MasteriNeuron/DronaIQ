import type { Metadata } from "next";
import { Send } from "lucide-react";
import { requireAdmin } from "@/lib/admin/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { PublishingConsole } from "../../_components/PublishingConsole";
import { StudioHero } from "../../_components/StudioUI";
import type {
  CircularPublishRow,
  DisclosurePublishRow,
  SitePageRow,
  SiteRedirectRow,
  SiteRevisionRow,
} from "../../_lib/api";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "Publishing & approvals · Website · School admin",
  robots: { index: false, follow: false },
};

export default async function WebsitePublishingPage() {
  const ctx = await requireAdmin("/admin/website/publishing", "website.manage");
  const db = createAdminClient();

  const [
    { data: settingsRow },
    { data: pagesData },
    { data: revisionsData },
    { data: redirectsData },
    { data: announcementsData },
    { data: circPubsData },
    { data: disclosuresData },
    { data: discPubsData },
  ] = await Promise.all([
    db
      .from("site_publication_settings")
      .select("workflow_enforced, default_locale, approval_slugs")
      .eq("tenant_id", ctx.tenantId)
      .maybeSingle(),
    db.from("site_pages").select("id, slug, title, status, updated_at").eq("tenant_id", ctx.tenantId).order("slug").limit(200),
    db
      .from("site_page_revisions")
      .select(
        "id, page_id, locale, revision_no, state, title, created_at, submitted_at, reviewed_at, review_note, self_approved, scheduled_publish_at, scheduled_unpublish_at, published_at, emergency",
      )
      .eq("tenant_id", ctx.tenantId)
      .order("created_at", { ascending: false })
      .limit(200),
    db
      .from("site_redirects")
      .select("id, from_path, to_path, status_code, active, reason, created_at")
      .eq("tenant_id", ctx.tenantId)
      .order("from_path")
      .limit(200),
    db
      .from("school_announcements")
      .select("id, title, category, status, audience_roles, publish_at, expires_at")
      .eq("tenant_id", ctx.tenantId)
      .order("publish_at", { ascending: false })
      .limit(100),
    db
      .from("site_circular_publications")
      .select("announcement_id, public_slug, authorised_at, public_until, withdrawn_at")
      .eq("tenant_id", ctx.tenantId)
      .is("withdrawn_at", null)
      .limit(200),
    db
      .from("cbse_disclosures")
      .select("id, section, item_key, label, value, document_url, expiry_date, is_public")
      .eq("tenant_id", ctx.tenantId)
      .order("section")
      .order("display_order")
      .limit(300),
    db
      .from("site_disclosure_publications")
      .select("disclosure_id, state, document_public, approved_at")
      .eq("tenant_id", ctx.tenantId)
      .limit(300),
  ]);

  const pages: SitePageRow[] = (pagesData ?? []).map((p) => ({
    id: String(p.id),
    slug: String(p.slug ?? ""),
    title: String(p.title ?? (p.slug ? `/${p.slug}` : "Home")),
    status: String(p.status ?? "draft"),
    updated_at: String(p.updated_at ?? ""),
  }));

  const revisions: SiteRevisionRow[] = (revisionsData ?? []).map((r) => ({
    id: String(r.id),
    page_id: String(r.page_id),
    locale: String(r.locale ?? "en"),
    revision_no: Number(r.revision_no ?? 1),
    state: r.state as SiteRevisionRow["state"],
    title: String(r.title ?? ""),
    created_at: String(r.created_at ?? ""),
    submitted_at: r.submitted_at ? String(r.submitted_at) : null,
    reviewed_at: r.reviewed_at ? String(r.reviewed_at) : null,
    review_note: r.review_note ? String(r.review_note) : null,
    self_approved: Boolean(r.self_approved),
    scheduled_publish_at: r.scheduled_publish_at ? String(r.scheduled_publish_at) : null,
    scheduled_unpublish_at: r.scheduled_unpublish_at ? String(r.scheduled_unpublish_at) : null,
    published_at: r.published_at ? String(r.published_at) : null,
    emergency: Boolean(r.emergency),
  }));

  const redirects: SiteRedirectRow[] = (redirectsData ?? []).map((r) => ({
    id: String(r.id),
    from_path: String(r.from_path),
    to_path: String(r.to_path),
    status_code: Number(r.status_code ?? 301),
    active: Boolean(r.active),
    reason: r.reason ? String(r.reason) : null,
    created_at: String(r.created_at ?? ""),
  }));

  const circPubByAnn = new Map<
    string,
    { public_slug: string; authorised_at: string; public_until: string | null; withdrawn_at: string | null }
  >();
  for (const cp of circPubsData ?? []) {
    circPubByAnn.set(String(cp.announcement_id), {
      public_slug: String(cp.public_slug),
      authorised_at: String(cp.authorised_at),
      public_until: cp.public_until ? String(cp.public_until) : null,
      withdrawn_at: cp.withdrawn_at ? String(cp.withdrawn_at) : null,
    });
  }

  const circulars: CircularPublishRow[] = (announcementsData ?? []).map((a) => {
    const pub = circPubByAnn.get(String(a.id));
    return {
      id: String(a.id),
      title: String(a.title ?? "Untitled"),
      category: a.category ? String(a.category) : null,
      status: String(a.status ?? "draft"),
      audience_roles: Array.isArray(a.audience_roles) ? a.audience_roles.map(String) : [],
      publish_at: a.publish_at ? String(a.publish_at) : null,
      expires_at: a.expires_at ? String(a.expires_at) : null,
      public_slug: pub?.public_slug ?? null,
      authorised_at: pub?.authorised_at ?? null,
      public_until: pub?.public_until ?? null,
      withdrawn_at: pub?.withdrawn_at ?? null,
    };
  });

  const discPubById = new Map<string, { state: "approved" | "withdrawn"; document_public: boolean; approved_at: string | null }>();
  for (const dp of discPubsData ?? []) {
    discPubById.set(String(dp.disclosure_id), {
      state: dp.state === "withdrawn" ? "withdrawn" : "approved",
      document_public: Boolean(dp.document_public),
      approved_at: dp.approved_at ? String(dp.approved_at) : null,
    });
  }

  const disclosures: DisclosurePublishRow[] = (disclosuresData ?? []).map((d) => {
    const pub = discPubById.get(String(d.id));
    return {
      id: String(d.id),
      section: String(d.section ?? ""),
      item_key: String(d.item_key ?? ""),
      label: String(d.label ?? ""),
      value: d.value ? String(d.value) : null,
      document_url: d.document_url ? String(d.document_url) : null,
      expiry_date: d.expiry_date ? String(d.expiry_date) : null,
      is_public: Boolean(d.is_public),
      pub_state: pub?.state ?? null,
      document_public: pub?.document_public ?? false,
      approved_at: pub?.approved_at ?? null,
    };
  });

  return (
    <>
      <StudioHero
        eyebrow={`${ctx.tenantName} · Website Studio`}
        title="Publishing, circulars & disclosures"
        subtitle="Manage page revision approvals, scheduled releases, public circular authorisations, and CBSE Appendix IX disclosures."
        icon={<Send className="h-5 w-5" />}
      />
      <PublishingConsole
        role={ctx.role}
        workflowEnforced={Boolean((settingsRow as { workflow_enforced?: boolean } | null)?.workflow_enforced)}
        pages={pages}
        revisions={revisions}
        redirects={redirects}
        circulars={circulars}
        disclosures={disclosures}
      />
    </>
  );
}
