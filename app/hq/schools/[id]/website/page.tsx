import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { z } from "zod";
import { PageHeader } from "@/components/admin/ui";
import { PhotoLibrary, type LibraryItem } from "@/components/hq/PhotoLibrary";
import { SectionEditor, type LibraryPhoto } from "@/components/hq/SiteContentEditor";
import { requireHqPermission } from "@/lib/hq/server";
import { BLOCK_TYPES, type BlockType } from "@/lib/site/blocks";
import { SECTION_FIELDS, SECTION_LABEL, SINGLE_OBJECT } from "@/lib/site/editor/fields";
import { publicMediaUrl } from "@/lib/site/mediaUrl";
import { createAdminClient } from "@/lib/supabase/admin";
import { addMediaAction, deleteMediaAction, saveSectionAction, updateMediaAction } from "./actions";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Website content · Founder HQ", robots: { index: false, follow: false } };

/**
 * Founder HQ: the DronaIQ team fills in a school's website while setting the school up: every section of the home page,
 * the header and footer, and the photo library. Only platform admins reach this page (anyone else gets a 404); every
 * save is validated against lib/site/blocks.ts and goes through an audited database function (migration 053).
 */
export default async function SchoolWebsiteContent({ params }: { params: Promise<{ id: string }> }) {
  const admin = await requireHqPermission("hq:site.edit");
  const id = z.string().uuid().safeParse((await params).id);
  if (!id.success) notFound();
  const db = createAdminClient();
  const [{ data: tenant }, { data: home }, { data: media }] = await Promise.all([
    db.from("tenants").select("id, slug, name").eq("id", id.data).maybeSingle(),
    db.from("site_pages").select("id").eq("tenant_id", id.data).eq("slug", "").maybeSingle(),
    db.from("campus_media").select("id, asset_id, storage_key, album, caption, alt_text, contains_students, parental_consent_verified, is_public, sort_order, kind")
      .eq("tenant_id", id.data).eq("kind", "image").order("sort_order").limit(300),
  ]);
  if (!tenant) notFound();
  const { data: blocks } = await db.from("site_blocks").select("id, block_type, page_id, enabled, content, position")
    .eq("tenant_id", id.data).or(home ? `page_id.is.null,page_id.eq.${home.id}` : "page_id.is.null").order("position");
  const byType = new Map<string, { enabled: boolean; content: Record<string, unknown> }>();
  for (const b of blocks ?? []) if (!byType.has(b.block_type)) byType.set(b.block_type, { enabled: b.enabled, content: (b.content ?? {}) as Record<string, unknown> });

  const { data: mine } = await db.from("site_assets").select("id").eq("tenant_id", id.data).eq("uploaded_by", admin.id).is("deleted_at", null).limit(1000);
  const own = new Set((mine ?? []).map((a) => a.id));
  const items: LibraryItem[] = (media ?? []).map((m) => ({
    id: m.id, key: m.storage_key, url: publicMediaUrl(tenant.id, m.storage_key), album: m.album ?? "", caption: m.caption ?? "", alt: m.alt_text ?? "",
    containsStudents: m.contains_students, consent: m.parental_consent_verified, isPublic: m.is_public, sort: m.sort_order,
    viewHref: m.asset_id && own.has(m.asset_id) ? `/api/v1/hq/schools/${tenant.id}/site-media?asset=${m.asset_id}` : undefined,
  }));
  const library: LibraryPhoto[] = items.filter((i) => i.url).map((i) => ({ key: i.key, url: i.url, label: [i.album, i.caption || i.alt || i.key.split("/").pop()].filter(Boolean).join(" · ") }));
  const order: BlockType[] = ["header", "hero", "principal_desk", "academics", "notice_board", "cbse_disclosure", "admissions", "faculty", "gallery", "footer"];

  return (
    <>
      <PageHeader title={`Website content: ${tenant.name}`} subtitle="Fill in each section while setting the school up. The design is chosen separately (sign-up or the school's Website design page).">
        <a href={`/s/${encodeURIComponent(tenant.slug)}`} target="_blank" rel="noopener" className="text-sm font-semibold text-adm-navy underline underline-offset-4">Open the website</a>
      </PageHeader>
      <h2 className="mb-2 mt-2 text-sm font-semibold text-adm-navy">Photo library ({items.length})</h2>
      <p className="mb-3 text-xs text-adm-mute">Photos here fill the gallery (albums become its filter chips) and can be picked for the hero, principal and gallery sections below. Upload first, then pick.</p>
      <PhotoLibrary tenantId={tenant.id} items={items} add={addMediaAction} update={updateMediaAction} remove={deleteMediaAction} uploadUrl={`/api/v1/hq/schools/${tenant.id}/site-media`} />
      <h2 className="mb-2 mt-8 text-sm font-semibold text-adm-navy">Sections</h2>
      <div className="space-y-3">
        {order.filter((t) => BLOCK_TYPES.includes(t)).map((t) => {
          const b = byType.get(t);
          return <SectionEditor key={t} tenantId={tenant.id} blockType={t} title={SECTION_LABEL[t]} fields={SECTION_FIELDS[t]} initial={b?.content ?? {}} enabled={b?.enabled ?? true}
            exists={!!b} single={[...SINGLE_OBJECT].filter((s) => s.startsWith(`${t}.`))} library={library} action={saveSectionAction} />;
        })}
      </div>
    </>
  );
}
