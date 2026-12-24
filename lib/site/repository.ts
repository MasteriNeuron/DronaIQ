import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { filterPublicGallery, type MediaRecord } from "@/lib/gallery/guard";
import type { BlockRow } from "./blocks";
import { memo } from "./memo";

export interface PageRecord { id: string; slug: string; title: string; seo: { title?: string; description?: string; ogImage?: string }; showInNav: boolean; sortOrder: number; updatedAt: string }
export interface DisclosureRecord {
  id: string; section: string; itemKey: string; label: string; value: string | null; documentUrl: string | null;
  selfAttested: boolean; issuedOn: string | null; expiryDate: string | null; displayOrder: number;
}

/** Every query is scoped by a tenantId that came from the resolved Host, never from the request. */
export interface SiteRepository {
  listPublishedPages(tenantId: string): Promise<PageRecord[]>;
  getPublishedPage(tenantId: string, slug: string): Promise<{ page: PageRecord; blocks: BlockRow[] } | null>;
  getGlobalBlocks(tenantId: string): Promise<BlockRow[]>;
  getPublicDisclosures(tenantId: string): Promise<DisclosureRecord[]>;
  getPublicMedia(tenantId: string): Promise<MediaRecord[]>;
}

type PageRow = { id: string; slug: string; title: string; seo: PageRecord["seo"] | null; show_in_nav: boolean; sort_order: number; updated_at: string };
type BlockDbRow = { id: string; block_type: string; variant: string | null; position: number; enabled: boolean; content: unknown };

const mapPage = (r: PageRow): PageRecord => ({ id: r.id, slug: r.slug, title: r.title, seo: r.seo ?? {}, showInNav: r.show_in_nav, sortOrder: r.sort_order, updatedAt: r.updated_at });
const mapBlock = (r: BlockDbRow): BlockRow => ({ id: r.id, blockType: r.block_type, variant: r.variant, position: r.position, enabled: r.enabled, content: r.content });
const PAGE_COLS = "id, slug, title, seo, show_in_nav, sort_order, updated_at";
const BLOCK_COLS = "id, block_type, variant, position, enabled, content";

export const supabaseSiteRepository: SiteRepository = {
  async listPublishedPages(tenantId) {
    const { data, error } = await createAdminClient().from("site_pages").select(PAGE_COLS)
      .eq("tenant_id", tenantId).eq("status", "published").order("sort_order");
    if (error) throw new Error(error.message);
    return (data as PageRow[]).map(mapPage);
  },
  async getPublishedPage(tenantId, slug) {
    const db = createAdminClient();
    const { data: page, error } = await db.from("site_pages").select(PAGE_COLS)
      .eq("tenant_id", tenantId).eq("status", "published").eq("slug", slug).maybeSingle();
    if (error) throw new Error(error.message);
    if (!page) return null;
    const { data: blocks, error: e2 } = await db.from("site_blocks").select(BLOCK_COLS)
      .eq("tenant_id", tenantId).eq("page_id", (page as PageRow).id).order("position");
    if (e2) throw new Error(e2.message);
    return { page: mapPage(page as PageRow), blocks: (blocks as BlockDbRow[]).map(mapBlock) };
  },
  async getGlobalBlocks(tenantId) {
    const { data, error } = await createAdminClient().from("site_blocks").select(BLOCK_COLS)
      .eq("tenant_id", tenantId).is("page_id", null).order("position");
    if (error) throw new Error(error.message);
    return (data as BlockDbRow[]).map(mapBlock);
  },
  /**
   * Only disclosures a principal has approved, whose content still matches the approval, that are public and unexpired (database
   * function site_public_disclosures). The old is_public flag alone never publishes anything. If the projection cannot be read the
   * list is empty: the page shows nothing rather than unapproved information.
   */
  async getPublicDisclosures(tenantId) {
    const { data, error } = await createAdminClient().rpc("site_public_disclosures", { p_tenant: tenantId });
    if (error || !Array.isArray(data)) return [];
    return (data as Array<{ section: string; item_key: string; label: string; value: string | null; document_url: string | null; self_attested: boolean; issued_on: string | null; expiry_date: string | null; display_order: number }>).map((r) => ({
      id: r.item_key, section: r.section, itemKey: r.item_key, label: r.label, value: r.value, documentUrl: r.document_url,
      selfAttested: r.self_attested, issuedOn: r.issued_on, expiryDate: r.expiry_date, displayOrder: r.display_order,
    }));
  },
  async getPublicMedia(tenantId) {
    // One database function decides what is public: reviewed copies of approved assets (consent verified for student images) and legacy
    // rows a principal has reviewed. Anything else is never returned, and if the read fails the gallery is empty.
    const { data, error } = await createAdminClient().rpc("site_public_gallery", { p_tenant: tenantId });
    if (error || !Array.isArray(data)) return [];
    const rows: MediaRecord[] = (data as Array<{ id: string; public_key: string; kind: MediaRecord["kind"]; album: string | null; caption: string | null; alt_text: string | null; contains_students: boolean; consent_verified: boolean; sort_order: number }>).map((r) => ({
      id: r.id, storageKey: r.public_key, kind: r.kind, album: r.album, caption: r.caption, altText: r.alt_text ?? "",
      containsStudents: r.contains_students, parentalConsentVerified: r.consent_verified, isPublic: true, sortOrder: r.sort_order,
    }));
    // Belt and braces: the renderer refuses student images without verified consent too.
    return filterPublicGallery(rows);
  },
};

/** The same reads, kept for a minute per school (lib/site/memo.ts). Only published, public content passes through here. */
export const cachedSiteRepository: SiteRepository = {
  listPublishedPages: (t) => memo(`pages:${t}`, () => supabaseSiteRepository.listPublishedPages(t)),
  getPublishedPage: (t, slug) => memo(`page:${t}:${slug}`, () => supabaseSiteRepository.getPublishedPage(t, slug)),
  getGlobalBlocks: (t) => memo(`globals:${t}`, () => supabaseSiteRepository.getGlobalBlocks(t)),
  getPublicDisclosures: (t) => memo(`disclosures:${t}`, () => supabaseSiteRepository.getPublicDisclosures(t)),
  getPublicMedia: (t) => memo(`media:${t}`, () => supabaseSiteRepository.getPublicMedia(t)),
};
