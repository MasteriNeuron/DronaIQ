"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireHqPermission } from "@/lib/hq/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { Reply, STATUSES, createSchoolSupport } from "@/lib/modules/school-support/service";
import type { FormState } from "@/components/admin/ActionForm";

/** The DronaIQ team answers a school's ticket. Platform admins only. */
export async function hqReplyAction(_: FormState, f: FormData): Promise<FormState> {
  const me = await requireHqPermission("hq:support.reply");
  const p = z.object({ id: z.string().uuid(), status: z.enum(STATUSES) }).safeParse({ id: f.get("id"), status: f.get("status") });
  const b = Reply.safeParse({ body: f.get("body") });
  if (!p.success) return { ok: false, message: "Choose a status." };
  if (!b.success) return { ok: false, message: "Write a reply first." };
  if (!(await createSchoolSupport(createAdminClient()).replyAsDronaiq(me.id, p.data.id, b.data.body, p.data.status))) return { ok: false, message: "Ticket not found." };
  revalidatePath(`/hq/support/schools/${p.data.id}`);
  return { ok: true, message: "Reply sent to the school." };
}

export async function hqStatusAction(_: FormState, f: FormData): Promise<FormState> {
  const me = await requireHqPermission("hq:support.reply");
  const p = z.object({ id: z.string().uuid(), status: z.enum(STATUSES) }).safeParse({ id: f.get("id"), status: f.get("status") });
  if (!p.success) return { ok: false, message: "Choose a status." };
  if (!(await createSchoolSupport(createAdminClient()).setStatus(me.id, p.data.id, p.data.status))) return { ok: false, message: "Ticket not found." };
  revalidatePath("/hq/support/schools");
  return { ok: true, message: "Saved." };
}
