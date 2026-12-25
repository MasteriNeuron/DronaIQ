"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireHqPermission } from "@/lib/hq/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { mayChangeHqRole } from "@/lib/authz/org";
import type { FormState } from "@/components/admin/ActionForm";

/** Only the owner changes a DronaIQ staff member's HQ role, never their own. Recorded in the platform audit log. */
export async function setHqRoleAction(_: FormState, f: FormData): Promise<FormState> {
  const me = await requireHqPermission("hq:admins.manage");
  const p = z.object({ userId: z.uuid(), role: z.string().max(20) }).safeParse({ userId: f.get("userId"), role: f.get("role") });
  if (!p.success) return { ok: false, message: "Choose a role." };
  const d = mayChangeHqRole({ userId: me.id, role: me.role }, { userId: p.data.userId }, p.data.role);
  if (!d.ok) return { ok: false, message: d.message };
  const db = createAdminClient();
  const { data: before } = await db.from("platform_admins").select("*").eq("user_id", p.data.userId).maybeSingle();
  const { data, error } = await db.from("platform_admins").update({ role: p.data.role }).eq("user_id", p.data.userId).select("user_id");
  if (error) return { ok: false, message: error.code === "42703" ? "HQ roles arrive with the next database update (migration 061)." : "Could not save." };
  if (!data?.length) return { ok: false, message: "That person is not on the DronaIQ team." };
  await db.from("platform_billing_audit").insert({ actor_user_id: me.id, action: "hq.role_changed", resource_type: "platform_admin", resource_id: p.data.userId,
    before_json: { role: (before as { role?: string } | null)?.role ?? null }, after_json: { role: p.data.role } });
  revalidatePath("/hq/team");
  return { ok: true, message: "Saved." };
}
