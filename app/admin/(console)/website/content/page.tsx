import type { Metadata } from "next";
import { ActionForm } from "@/components/admin/ActionForm";
import { Card, PageHeader, inputCls } from "@/components/admin/ui";
import { PhotoLibrary, type LibraryItem } from "@/components/hq/PhotoLibrary";
import { SectionEditor, type LibraryPhoto } from "@/components/hq/SiteContentEditor";
import { requireAdmin } from "@/lib/admin/server";
import { BLOCK_TYPES, type BlockType } from "@/lib/site/blocks";
import { SECTION_FIELDS, SECTION_LABEL, SINGLE_OBJECT } from "@/lib/site/editor/fields";
import { LOOK_HEAD_FONTS, LOOK_TEXT_FONTS } from "@/lib/site/look/fonts";
import { publicMediaUrl } from "@/lib/site/mediaUrl";
import { createAdminClient } from "@/lib/supabase/admin";
import { addMediaAction, deleteMediaAction, saveFontsAction, saveSectionAction, setLogoAction, updateMediaAction } from "./actions";
import { LogoUpload } from "@/components/admin/LogoUpload";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Website content · School admin", robots: { index: false, follow: false } };

const SIZES = [["s", "Small"], ["m", "Normal"], ["l", "Large"], ["xl", "Extra large"]] as const;

/**
 * The school's own website editor: photos, every section's text (notices, principal's message, admissions…), and the
 * fonts and text size. Principal and office staff (website.manage). Every save is checked against lib/site/blocks.ts
 * and goes through an audited database function that re-checks the role (migration 057).
 */
export default async function WebsiteContentPage() {
  const ctx = await requireAdmin("/admin/website/content", "website.manage");
  const db = createAdminClient();
  const [{ data: tenant }, { data: home }, { data: media }] = await Promise.all([
    db.from("tenants").select("id, slug, brand_config").eq("id", ctx.tenantId).maybeSingle(),
    db.from("site_pages").select("id").eq("tenant_id", ctx.tenantId).eq("slug", "").maybeSingle(),
    db.from("campus_media").select("id, storage_key, album, caption, alt_text, contains_students, parental_consent_verified, is_public, sort_order, kind")
      .eq("tenant_id", ctx.tenantId).eq("kind", "image").order("sort_order").limit(300),
  ]);
  const { data: blocks } = await db.from("site_blocks").select("id, block_type, page_id, enabled, content, position")
    .eq("tenant_id", ctx.tenantId).or(home ? `page_id.is.null,page_id.eq.${home.id}` : "page_id.is.null").order("position");
  const byType = new Map<string, { enabled: boolean; content: Record<string, unknown> }>();
  for (const b of blocks ?? []) if (!byType.has(b.block_type)) byType.set(b.block_type, { enabled: b.enabled, content: (b.content ?? {}) as Record<string, unknown> });
  const items: LibraryItem[] = (media ?? []).map((m) => ({
    id: m.id, key: m.storage_key, url: publicMediaUrl(ctx.tenantId, m.storage_key), album: m.album ?? "", caption: m.caption ?? "", alt: m.alt_text ?? "",
    containsStudents: m.contains_students, consent: m.parental_consent_verified, isPublic: m.is_public, sort: m.sort_order,
  }));
  const library: LibraryPhoto[] = items.filter((i) => i.url).map((i) => ({ key: i.key, url: i.url, label: [i.album, i.caption || i.alt || i.key.split("/").pop()].filter(Boolean).join(" · ") }));
  const order: BlockType[] = ["header", "hero", "notice_board", "principal_desk", "academics", "admissions", "faculty", "gallery", "cbse_disclosure", "footer"];
  const design = ((tenant?.brand_config as { design?: Record<string, string> } | null)?.design ?? {});

  return (
    <>
      <PageHeader title="Website content" subtitle={`${ctx.tenantName} · photos, notices and the text of every section`}>
        <a href={`/s/${encodeURIComponent(ctx.tenantSlug)}`} target="_blank" rel="noopener" className="text-sm font-semibold text-adm-navy underline underline-offset-4">Open your website</a>
      </PageHeader>

      <Card title="School logo">
        <LogoUpload current={typeof (tenant?.brand_config as { logo?: unknown } | null)?.logo === "string" ? publicMediaUrl(ctx.tenantId, (tenant!.brand_config as { logo: string }).logo) : null} save={setLogoAction} />
        <p className="mt-3 text-xs text-adm-mute">Shows on your website header, your sign-in page and the student details form.</p>
      </Card>

      <Card title="Fonts and text size">
        <ActionForm action={saveFontsAction} submitLabel="Save fonts" resetOnSuccess={false} className="grid gap-4 sm:grid-cols-3">
          <label className="block text-sm font-medium text-adm-ink">Heading font
            <select name="lkh" defaultValue={design.lkh ?? ""} className={`${inputCls} mt-1`}>
              <option value="">Design default</option>
              {LOOK_HEAD_FONTS.map((f, i) => <option key={f.name} value={String(i + 1)}>{f.name}</option>)}
            </select>
          </label>
          <label className="block text-sm font-medium text-adm-ink">Text font
            <select name="lkt" defaultValue={design.lkt ?? ""} className={`${inputCls} mt-1`}>
              <option value="">Design default</option>
              {LOOK_TEXT_FONTS.map((f, i) => <option key={f.name} value={String(i + 1)}>{f.name}</option>)}
            </select>
          </label>
          <label className="block text-sm font-medium text-adm-ink">Text size
            <select name="fsz" defaultValue={design.fsz ?? "m"} className={`${inputCls} mt-1`}>
              {SIZES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </select>
          </label>
        </ActionForm>
        <p className="mt-3 text-xs text-adm-mute">{LOOK_HEAD_FONTS.length} heading fonts and {LOOK_TEXT_FONTS.length} text fonts. Hindi text uses a matching Devanagari font. Open your website after saving to see them.</p>
      </Card>

      <h2 className="mb-2 mt-6 text-sm font-semibold text-adm-navy">Photos ({items.length})</h2>
      <p className="mb-3 text-xs text-adm-mute">Photos fill the gallery (albums become its filter buttons) and can be picked for the banner, principal and gallery sections below. A photo showing students goes public only after you confirm parental consent.</p>
      <PhotoLibrary tenantId={ctx.tenantId} items={items} add={addMediaAction} update={updateMediaAction} remove={deleteMediaAction} uploadUrl="/api/admin/site-media" />

      <h2 className="mb-2 mt-8 text-sm font-semibold text-adm-navy">Sections</h2>
      <div className="space-y-3">
        {order.filter((t) => BLOCK_TYPES.includes(t)).map((t) => {
          const b = byType.get(t);
          return <SectionEditor key={t} tenantId={ctx.tenantId} blockType={t} title={SECTION_LABEL[t]} fields={SECTION_FIELDS[t]} initial={b?.content ?? {}} enabled={b?.enabled ?? true}
            exists={!!b} single={[...SINGLE_OBJECT].filter((s) => s.startsWith(`${t}.`))} library={library} action={saveSectionAction} />;
        })}
      </div>
    </>
  );
}
