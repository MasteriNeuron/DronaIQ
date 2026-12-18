"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireHqPermission } from "@/lib/hq/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { BLOCK_TYPES, blockSchemas, type BlockType } from "@/lib/site/blocks";
import { forgetSite } from "@/lib/site/memo";
import type { FormState } from "@/components/admin/ActionForm";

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

const MediaFields = z.object({
  album: z.string().trim().max(40).default(""), caption: z.string().trim().max(120).default(""), alt: z.string().trim().max(200).default(""),
  containsStudents: z.enum(["true", "false"]), consent: z.enum(["true", "false"]), isPublic: z.enum(["true", "false"]),
});
const mediaArgs = (f: FormData) => ({
  album: f.get("album") ?? "", caption: f.get("caption") ?? "", alt: f.get("alt") ?? "",
  containsStudents: f.get("containsStudents") ? "true" : "false", consent: f.get("consent") ? "true" : "false", isPublic: f.get("isPublic") ? "true" : "false",
});

/** Records a photo the team has just uploaded (the browser uploads it straight to storage with a short-lived link). */
export async function addMediaAction(_: FormState, f: FormData): Promise<FormState> {
  const admin = await requireHqPermission("hq:site.edit");
  const p = z.object({ tenantId: Id, key: z.string().max(300) }).and(MediaFields).safeParse({ tenantId: f.get("tenantId"), key: f.get("key"), ...mediaArgs(f) });
  if (!p.success) return fail("Check the photo details.");
  if (!p.data.key.startsWith(`tenants/${p.data.tenantId}/public/`) || /(^|\/)\.\.(\/|$)|\/\//.test(p.data.key)) return fail("Upload the photo again.");
  if (p.data.isPublic === "true" && p.data.containsStudents === "true" && p.data.consent !== "true") return fail("A photo showing students needs parental consent before it can be public.");
  const { error } = await createAdminClient().rpc("hq_add_media", {
    p_actor: admin.id, p_tenant_id: p.data.tenantId, p_key: p.data.key, p_album: p.data.album, p_caption: p.data.caption, p_alt: p.data.alt,
    p_contains_students: p.data.containsStudents === "true", p_consent: p.data.consent === "true", p_public: p.data.isPublic === "true",
  });
  if (clean(error)) return fail(clean(error)!);
  forgetSite(p.data.tenantId);
  revalidatePath(`/hq/schools/${p.data.tenantId}/website`);
  return { ok: true, message: "Photo added." };
}

export async function updateMediaAction(_: FormState, f: FormData): Promise<FormState> {
  const admin = await requireHqPermission("hq:site.edit");
  const p = z.object({ tenantId: Id, id: Id, sort: z.coerce.number().int().min(0).max(100000) }).and(MediaFields)
    .safeParse({ tenantId: f.get("tenantId"), id: f.get("id"), sort: f.get("sort") ?? 0, ...mediaArgs(f) });
  if (!p.success) return fail("Check the photo details.");
  if (p.data.isPublic === "true" && p.data.containsStudents === "true" && p.data.consent !== "true") return fail("A photo showing students needs parental consent before it can be public.");
  const { error } = await createAdminClient().rpc("hq_update_media", {
    p_actor: admin.id, p_tenant_id: p.data.tenantId, p_id: p.data.id, p_album: p.data.album, p_caption: p.data.caption, p_alt: p.data.alt,
    p_contains_students: p.data.containsStudents === "true", p_consent: p.data.consent === "true", p_public: p.data.isPublic === "true", p_sort: p.data.sort,
  });
  if (clean(error)) return fail(clean(error)!);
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
