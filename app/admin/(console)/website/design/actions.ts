"use server";
import { revalidatePath } from "next/cache";
import { runAdminAction } from "@/lib/admin/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { siteDesignPatch } from "@/lib/site/sections/save";
import { designKey, takenDesigns } from "@/lib/onboarding/designs";
import type { FormState } from "@/components/admin/ActionForm";
import { UserError } from "@/lib/admin/errors";

/** Saves the school's website look. Principals and office staff only (website.manage); the database checks the role again. */
export async function saveSiteDesignAction(_: FormState, f: FormData): Promise<FormState> {
  const patch = siteDesignPatch(Object.fromEntries([...f.entries()].filter(([k]) => !k.startsWith("$ACTION"))));
  if (!patch) return { ok: false, message: "Pick a layout and a colour palette." };
  const r = await runAdminAction("website.manage", undefined, async (ctx) => {
    const db = createAdminClient();
    const { data } = await db.from("tenants").select("city, state, brand_config").eq("id", ctx.tenantId).maybeSingle();
    const row = data as { city?: string | null; state?: string | null; brand_config?: { design?: { layout?: string; palette?: string }; location?: { district?: string } } | null } | null;
    const current = row?.brand_config?.design;
    // One look per district, as at sign-up; keeping the school's own current look is always fine.
    if (!(current?.layout === patch.layout && current?.palette === patch.palette)) {
      const taken = await takenDesigns(db, { district: row?.brand_config?.location?.district ?? row?.city, state: row?.state });
      if (taken.includes(designKey(patch.layout!, patch.palette!))) return "taken" as const;
    }
    const { error } = await db.rpc("school_set_site_design", { p_actor: ctx.userId, p_tenant_id: ctx.tenantId, p_design: patch });
    if (error) throw new UserError(error.code === "42501" ? "Only the principal or the office can change the website design." : "The design could not be saved. Please try again.");
    return "saved" as const;
  });
  if (!r.ok) return { ok: false, message: r.error };
  if (r.data === "taken") return { ok: false, message: "A school in your district already uses this exact layout and colours. Pick another colour or layout." };
  revalidatePath("/admin/website/design");
  return { ok: true, message: "Saved. Your website shows the new design now." };
}
