"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireHqPermission } from "@/lib/hq/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { BLOCK_TYPES, blockSchemas, type BlockType } from "@/lib/site/blocks";
import { forgetSite } from "@/lib/site/memo";
import type { FormState } from "@/components/admin/ActionForm";
import { resolveAssetByKey } from "@/lib/modules/site-assets/legacy-upload";
import { createRuntimeAssetService } from "@/lib/modules/site-assets/runtime";

const Id = z.string().uuid();
const fail = (message: string): FormState => ({ ok: false, message });
const clean = (e: { message: string } | null) => (e ? (/forbidden/.test(e.message) ? "Not allowed." : /not found/.test(e.message) ? "Not found." : e.message.slice(0, 160)) : null);

/** Where a validation problem is, in words the team can act on: "Notices › item 3 › date". */
function where(path: (string | number | symbol)[]): string {
  return path.map((p) => (typeof p === "number" ? `item ${p + 1}` : String(p))).join(" › ") || "content";
}

/** Saves one section of a school's site. The content must match the block's schema exactly (lib/site/blocks.ts). */
export async function saveSectionAction(_: FormState, f: FormData): Promise<FormState> {
  const admin = await requireHqPermission("hq:site.edit");
  const base = z.object({ tenantId: Id, blockType: z.enum(BLOCK_TYPES as [BlockType, ...BlockType[]]), enabled: z.enum(["true", "false"]) })
    .safeParse({ tenantId: f.get("tenantId"), blockType: f.get("blockType"), enabled: f.get("enabled") });
  if (!base.success) return fail("Invalid request.");
  const raw = String(f.get("content") ?? "");
  if (raw.length > 180_000) return fail("This section is too long.");
  let json: unknown;
  try { json = JSON.parse(raw); } catch { return fail("Invalid content."); }
  const parsed = blockSchemas[base.data.blockType].safeParse(json);
  if (!parsed.success) {
    const i = parsed.error.issues[0]!;
    return fail(`Check ${where(i.path)}: ${i.message.toLowerCase()}.`);
  }
  const { error } = await createAdminClient().rpc("hq_set_site_block", {
    p_actor: admin.id, p_tenant_id: base.data.tenantId, p_block_type: base.data.blockType, p_content: parsed.data, p_enabled: base.data.enabled === "true",
  });
  if (clean(error)) return fail(clean(error)!);
  forgetSite(base.data.tenantId);
  revalidatePath(`/hq/schools/${base.data.tenantId}/website`);
  return { ok: true, message: "Saved. The website shows it within a minute." };
}

/**
 * The team arranges a school's gallery from that school's REGISTERED assets (migration 067). The team cannot upload public files any more
 * (the old upload route is retired) and cannot assert consent or "no students": the asset's own record decides, and only a principal's approval
 * makes it public.
 */
const MediaFields = z.object({
  album: z.string().trim().max(40).default(""), caption: z.string().trim().max(120).default(""), alt: z.string().trim().max(200).default(""),
  isPublic: z.enum(["true", "false"]),
});
const mediaArgs = (f: FormData) => ({ album: f.get("album") ?? "", caption: f.get("caption") ?? "", alt: f.get("alt") ?? "", isPublic: f.get("isPublic") ? "true" : "false" });
const mediaClean = (e: { message: string; code?: string } | null) =>
  e && (e.code === "55000" || /approved|consent|publish|withdraw|not allowed/i.test(e.message)) ? "A photo can be public only after the school's principal approves it, and photos showing students also need verified consent." : clean(e);

/** Adds a registered photo of this school: one the team has just uploaded (checked here first) or one the school registered. */
export async function addMediaAction(_: FormState, f: FormData): Promise<FormState> {
  const admin = await requireHqPermission("hq:site.edit");
  const p = z.object({ tenantId: Id, key: z.string().max(300) }).and(MediaFields).safeParse({ tenantId: f.get("tenantId"), key: f.get("key"), ...mediaArgs(f) });
  if (!p.success) return fail("Check the photo details.");
  const asset = await resolveAssetByKey(p.data.tenantId, p.data.key);
  if (!asset) return fail("That photo is not registered for this school. Upload it again.");
  const db = createAdminClient();
  if (asset.processing_status === "uploading" || asset.processing_status === "failed") {
    // The server reads the stored file itself: size, real type and dimensions.
    try {
      const out = await createRuntimeAssetService().completeUpload({ tenantId: p.data.tenantId, userId: admin.id }, asset.id);
      if (out.status !== "verified") return fail("That file could not be checked. Choose the photo again.");
    } catch { return fail("That file could not be checked. Press the button again, or choose the photo again."); }
  }
  if (f.get("containsStudents")) {
    const { error } = await db.rpc("site_asset_declare_students", { p_actor: admin.id, p_tenant: p.data.tenantId, p_asset: asset.id, p_contains: true });
    // Someone else's asset: the school's own record of who is shown stands.
    if (error && error.code !== "42501") return fail(clean(error)!);
  }
  // Only an approved asset can be shown. Anything else goes in hidden, and can be switched on after approval.
  const show = p.data.isPublic === "true" && asset.visibility === "approved_public";
  const { error } = await db.rpc("hq_add_media", {
    p_actor: admin.id, p_tenant_id: p.data.tenantId, p_asset_id: asset.id, p_album: p.data.album, p_caption: p.data.caption, p_alt: p.data.alt, p_public: show,
  });
  if (mediaClean(error)) return fail(mediaClean(error)!);
  forgetSite(p.data.tenantId);
  revalidatePath(`/hq/schools/${p.data.tenantId}/website`);
  return { ok: true, message: show ? "Photo added to the website." : "Photo saved, not shown yet. The school's principal approves it under Website, Assets; then tick Show on the website." };
}

export async function updateMediaAction(_: FormState, f: FormData): Promise<FormState> {
  const admin = await requireHqPermission("hq:site.edit");
  const p = z.object({ tenantId: Id, id: Id, sort: z.coerce.number().int().min(0).max(100000) }).and(MediaFields)
    .safeParse({ tenantId: f.get("tenantId"), id: f.get("id"), sort: f.get("sort") ?? 0, ...mediaArgs(f) });
  if (!p.success) return fail("Check the photo details.");
  const { error } = await createAdminClient().rpc("hq_update_media", {
    p_actor: admin.id, p_tenant_id: p.data.tenantId, p_id: p.data.id, p_album: p.data.album, p_caption: p.data.caption, p_alt: p.data.alt, p_public: p.data.isPublic === "true", p_sort: p.data.sort,
  });
  if (mediaClean(error)) return fail(mediaClean(error)!);
  forgetSite(p.data.tenantId);
  revalidatePath(`/hq/schools/${p.data.tenantId}/website`);
  return { ok: true, message: "Saved." };
}

export async function deleteMediaAction(_: FormState, f: FormData): Promise<FormState> {
  const admin = await requireHqPermission("hq:site.edit");
  const p = z.object({ tenantId: Id, id: Id }).safeParse({ tenantId: f.get("tenantId"), id: f.get("id") });
  if (!p.success) return fail("Invalid request.");
  const { error } = await createAdminClient().rpc("hq_delete_media", { p_actor: admin.id, p_tenant_id: p.data.tenantId, p_id: p.data.id });
  if (clean(error)) return fail(clean(error)!);
  forgetSite(p.data.tenantId);
  revalidatePath(`/hq/schools/${p.data.tenantId}/website`);
  return { ok: true, message: "Removed from the website." };
}
