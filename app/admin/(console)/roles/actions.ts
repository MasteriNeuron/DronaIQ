"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { runAdminAction } from "@/lib/admin/server";
import { decideDesignation } from "@/lib/admin/roleAssign";
import { UserError } from "@/lib/admin/errors";
import { createAdminClient } from "@/lib/supabase/admin";
import { writeAuditLog } from "@/lib/modules/audit";
import type { FormState } from "@/components/admin/ActionForm";

const Input = z.object({ membership: z.uuid(), designation: z.string().max(40).regex(/^$|^[a-z][a-z_]{1,39}$/) });

/**
 * Gives a person in this school a role from the catalogue (or clears it). The school comes from the signed-in
 * principal's session; the membership must belong to that school. Written to the audit log with the actor.
 */
export async function setDesignationAction(_: FormState, f: FormData): Promise<FormState> {
  const p = Input.safeParse({ membership: f.get("membership"), designation: f.get("designation") ?? "" });
  if (!p.success) return { ok: false, message: "Choose a role from the list." };
  const r = await runAdminAction("roles.manage", undefined, async (ctx) => {
    const db = createAdminClient();
    const { data: m } = await db.from("tenant_memberships").select("id, user_id, role, status, designation").eq("id", p.data.membership).eq("tenant_id", ctx.tenantId).maybeSingle();
    if (!m) throw new UserError("That person is not in your school.");
    const d = decideDesignation({ actorUserId: ctx.userId, target: { userId: String(m.user_id), role: String(m.role), status: String(m.status) }, designation: p.data.designation });
    if (!d.ok) throw new UserError(d.message);
    if ((m.designation ?? null) === d.value) return "unchanged";
    const { error } = await db.from("tenant_memberships").update({ designation: d.value }).eq("id", m.id).eq("tenant_id", ctx.tenantId);
    if (error) throw error;
    await writeAuditLog(db, { tenantId: ctx.tenantId, actorUserId: ctx.userId, actorRole: ctx.role, action: "membership.designation_set", resourceType: "tenant_membership", resourceId: String(m.id),
      metadata: { from: m.designation ?? null, to: d.value, base_role: m.role } });
    return "saved";
  });
  if (!r.ok) return { ok: false, message: r.error };
  revalidatePath("/admin/roles");
  return { ok: true, message: r.data === "unchanged" ? "No change." : "Saved. It applies from their next page." };
}
