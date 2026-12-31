"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { runAdminAction } from "@/lib/admin/server";
import { UserError } from "@/lib/admin/errors";
import { createAdminClient } from "@/lib/supabase/admin";
import { BLOCK_TYPES, blockSchemas, type BlockType } from "@/lib/site/blocks";
import { forgetSite } from "@/lib/site/memo";
import { LOOK_AXES } from "@/lib/site/look/parse";
import { TEXT_SIZES } from "@/lib/site/sections/catalog";
import type { FormState } from "@/components/admin/ActionForm";
import { createRuntimeAssetService } from "@/lib/modules/site-assets/runtime";
import { resolveAssetByKey } from "@/lib/modules/site-assets/legacy-upload";

/**
 * The school edits its own website (migration 057). The school always comes from the signed-in session: the hidden
 * `tenantId` the shared editor forms send is ignored. Needs website.manage; the database checks the role again.
 */
const PATH = "/admin/website/content";
const Id = z.string().uuid();
const where = (path: PropertyKey[]) => path.map((p) => (typeof p === "number" ? `item ${p + 1}` : String(p))).join(" › ") || "content";
const dbError = (e: { message: string } | null) => {
  if (!e) return;
  throw new UserError(/forbidden/.test(e.message) ? "Your role cannot change the website." : /not found/.test(e.message) ? "That no longer exists. Refresh the page." : "Could not save. Please try again.");
};
async function run(work: (ctx: { tenantId: string; userId: string }) => Promise<void>, ok: string): Promise<FormState> {
  const r = await runAdminAction("website.manage", undefined, async (ctx) => { await work(ctx); forgetSite(ctx.tenantId); });
  if (!r.ok) return { ok: false, message: r.error };
  revalidatePath(PATH);
  return { ok: true, message: ok };
}

export async function saveSectionAction(_: FormState, f: FormData): Promise<FormState> {
  const base = z.object({ blockType: z.enum(BLOCK_TYPES as [BlockType, ...BlockType[]]), enabled: z.enum(["true", "false"]) }).safeParse({ blockType: f.get("blockType"), enabled: f.get("enabled") });
  if (!base.success) return { ok: false, message: "Invalid request." };
  const raw = String(f.get("content") ?? "");
  if (raw.length > 180_000) return { ok: false, message: "This section is too long." };
  let json: unknown;
  try { json = JSON.parse(raw); } catch { return { ok: false, message: "Invalid content." }; }
  const parsed = blockSchemas[base.data.blockType].safeParse(json);
  if (!parsed.success) { const i = parsed.error.issues[0]!; return { ok: false, message: `Check ${where(i.path)}: ${i.message.toLowerCase()}.` }; }
  return run(async (ctx) => {
    const { error } = await createAdminClient().rpc("school_set_site_block", { p_actor: ctx.userId, p_tenant_id: ctx.tenantId, p_block_type: base.data.blockType, p_content: parsed.data, p_enabled: base.data.enabled === "true" });
    dbError(error);
  }, "Saved. Your website shows it within a minute.");
}

/**
 * Photos enter the website through the asset lifecycle (migrations 066/067): the upload is a PRIVATE asset, a principal approves it, the server
 * copies it, and only then can a gallery item be public. `containsStudents` can only be declared as YES here (a principal confirms NO elsewhere);
 * there is no consent checkbox because consent is owned by another module and a typed claim proves nothing.
 */
const MediaFields = z.object({
  album: z.string().trim().max(40).default(""), caption: z.string().trim().max(120).default(""), alt: z.string().trim().max(200).default(""),
  isPublic: z.enum(["true", "false"]),
});
const mediaArgs = (f: FormData) => ({ album: f.get("album") ?? "", caption: f.get("caption") ?? "", alt: f.get("alt") ?? "", isPublic: f.get("isPublic") ? "true" : "false" });
const mediaDbError = (e: { message: string; code?: string } | null) => {
  if (!e) return;
  if (e.code === "55000" || /approved|consent|publish|withdraw|not allowed/i.test(e.message)) throw new UserError("A photo can be public only after the principal approves it, and photos showing students also need verified consent.");
  dbError(e);
};

export async function addMediaAction(_: FormState, f: FormData): Promise<FormState> {
  const p = z.object({ key: z.string().max(300) }).and(MediaFields).safeParse({ key: f.get("key"), ...mediaArgs(f) });
  if (!p.success) return { ok: false, message: "Check the photo details." };
  const students = Boolean(f.get("containsStudents"));
  return run(async (ctx) => {
    const asset = await resolveAssetByKey(ctx.tenantId, p.data.key);
    if (!asset) throw new UserError("Upload the photo again.");
    if (asset.processing_status === "uploading" || asset.processing_status === "failed") {
      const out = await createRuntimeAssetService().completeUpload({ tenantId: ctx.tenantId, userId: ctx.userId }, asset.id);
      if (out.status !== "verified") throw new UserError("That file could not be checked. Upload it again.");
    }
    const db = createAdminClient();
    if (students) { const r = await db.rpc("site_asset_declare_students", { p_actor: ctx.userId, p_tenant: ctx.tenantId, p_asset: asset.id, p_contains: true }); mediaDbError(r.error); }
    const { error } = await db.rpc("school_add_media", { p_actor: ctx.userId, p_tenant_id: ctx.tenantId, p_asset_id: asset.id, p_album: p.data.album, p_caption: p.data.caption, p_alt: p.data.alt, p_public: p.data.isPublic === "true" });
    mediaDbError(error);
  }, "Photo added. It shows publicly once the principal approves it.");
}

export async function updateMediaAction(_: FormState, f: FormData): Promise<FormState> {
  const p = z.object({ id: Id, sort: z.coerce.number().int().min(0).max(100000) }).and(MediaFields).safeParse({ id: f.get("id"), sort: f.get("sort") ?? 0, ...mediaArgs(f) });
  if (!p.success) return { ok: false, message: "Check the photo details." };
  return run(async (ctx) => {
    const { error } = await createAdminClient().rpc("school_update_media", { p_actor: ctx.userId, p_tenant_id: ctx.tenantId, p_id: p.data.id, p_album: p.data.album, p_caption: p.data.caption, p_alt: p.data.alt, p_public: p.data.isPublic === "true", p_sort: p.data.sort });
    mediaDbError(error);
  }, "Saved.");
}

export async function deleteMediaAction(_: FormState, f: FormData): Promise<FormState> {
  const p = Id.safeParse(f.get("id"));
  if (!p.success) return { ok: false, message: "Invalid request." };
  return run(async (ctx) => { const { error } = await createAdminClient().rpc("school_delete_media", { p_actor: ctx.userId, p_tenant_id: ctx.tenantId, p_id: p.data }); dbError(error); }, "Removed from the website.");
}

/** Heading font, text font and text size for the whole website. "" puts a choice back to the design's own. */
export async function saveFontsAction(_: FormState, f: FormData): Promise<FormState> {
  const num = (k: "lkh" | "lkt") => z.union([z.literal(""), z.string().regex(/^\d{1,3}$/).refine((v) => Number(v) >= 1 && Number(v) <= LOOK_AXES[k].names.length)]);
  const p = z.object({ lkh: num("lkh"), lkt: num("lkt"), fsz: z.enum(["", ...TEXT_SIZES]) }).safeParse({ lkh: f.get("lkh") ?? "", lkt: f.get("lkt") ?? "", fsz: f.get("fsz") ?? "" });
  if (!p.success) return { ok: false, message: "Choose from the lists." };
  return run(async (ctx) => {
    const { error } = await createAdminClient().rpc("school_set_site_design", { p_actor: ctx.userId, p_tenant_id: ctx.tenantId, p_design: { lkh: p.data.lkh, lkt: p.data.lkt, fsz: p.data.fsz === "m" ? "" : p.data.fsz } });
    dbError(error);
  }, "Fonts saved. Your website shows them within a minute.");
}

/** The school's logo: an approved logo asset (its reviewed public copy), or "" to remove it. The database refuses any other key. */
export async function setLogoAction(_: FormState, f: FormData): Promise<FormState> {
  const key = String(f.get("key") ?? "");
  if (key.length > 300) return { ok: false, message: "Upload the logo again." };
  return run(async (ctx) => {
    let publicKey: string | null = null;
    if (key) {
      const asset = await resolveAssetByKey(ctx.tenantId, key);
      if (!asset) throw new UserError("Upload the logo again.");
      const db = createAdminClient();
      const { data } = await db.from("site_assets").select("public_key, visibility, public_ready_at").eq("id", asset.id).eq("tenant_id", ctx.tenantId).maybeSingle();
      if (!data || data.visibility !== "approved_public" || !data.public_ready_at || !data.public_key) throw new UserError("The logo can be used once the principal has approved it.");
      publicKey = data.public_key;
    }
    const { error } = await createAdminClient().rpc("school_set_logo", { p_actor: ctx.userId, p_tenant_id: ctx.tenantId, p_key: publicKey });
    mediaDbError(error);
  }, key ? "Logo saved. It shows on your website and sign-in page within a minute." : "Logo removed.");
}
