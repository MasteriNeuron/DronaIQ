"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireHqPermission } from "@/lib/hq/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { createGroupService } from "@/lib/modules/groups/service";
import type { FormState } from "@/components/admin/ActionForm";

const done = async (actor: string, action: string, detail: Record<string, unknown>, r: { ok: true } | { ok: false; message: string }, ok: string): Promise<FormState> => {
  if (!r.ok) return { ok: false, message: r.message };
  await createAdminClient().from("platform_billing_audit").insert({ actor_user_id: actor, action, resource_type: "school_group", resource_id: String(detail.group ?? ""), after_json: detail });
  revalidatePath("/hq/groups");
  return { ok: true, message: ok };
};

export async function createGroupAction(_: FormState, f: FormData): Promise<FormState> {
  const me = await requireHqPermission("hq:groups.manage");
  const name = z.string().trim().min(2).max(160).safeParse(f.get("name"));
  if (!name.success) return { ok: false, message: "Give the group a name." };
  return done(me.id, "group.created", { name: name.data }, await createGroupService(createAdminClient()).create(me.id, name.data), "Group created.");
}

export async function addGroupSchoolAction(_: FormState, f: FormData): Promise<FormState> {
  const me = await requireHqPermission("hq:groups.manage");
  const p = z.object({ group: z.uuid(), slug: z.string().trim().min(2).max(64) }).safeParse({ group: f.get("group"), slug: f.get("slug") });
  if (!p.success) return { ok: false, message: "Type the school's address name (slug)." };
  return done(me.id, "group.school_added", { group: p.data.group, school: p.data.slug }, await createGroupService(createAdminClient()).addSchool(me.id, p.data.group, p.data.slug), "School added to the group.");
}

export async function addGroupMemberAction(_: FormState, f: FormData): Promise<FormState> {
  const me = await requireHqPermission("hq:groups.manage");
  const p = z.object({ group: z.uuid(), email: z.email(), role: z.string().max(30) }).safeParse({ group: f.get("group"), email: f.get("email"), role: f.get("role") });
  if (!p.success) return { ok: false, message: "Type an email and choose a role." };
  return done(me.id, "group.member_added", { group: p.data.group, role: p.data.role }, await createGroupService(createAdminClient()).addMember(me.id, p.data.group, p.data.email, p.data.role), "Added. They see the group's schools read-only.");
}

export async function endGroupMemberAction(_: FormState, f: FormData): Promise<FormState> {
  const me = await requireHqPermission("hq:groups.manage");
  const id = z.uuid().safeParse(f.get("id"));
  if (!id.success) return { ok: false, message: "Choose a person." };
  return done(me.id, "group.member_ended", { membership: id.data }, await createGroupService(createAdminClient()).endMember(id.data), "Role ended.");
}
