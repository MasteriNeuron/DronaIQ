"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { runAdminAction } from "@/lib/admin/server";
import { UserError } from "@/lib/admin/errors";
import { createAdminClient } from "@/lib/supabase/admin";
import { NewTicket, Reply, createSchoolSupport } from "@/lib/modules/school-support/service";
import type { FormState } from "@/components/admin/ActionForm";

/** The school's side of its helpdesk with DronaIQ. The school always comes from the signed-in session. */
const svc = () => createSchoolSupport(createAdminClient());
const Id = z.string().uuid();

export async function createTicketAction(_: FormState, f: FormData): Promise<FormState> {
  const p = NewTicket.safeParse({ subject: f.get("subject"), category: f.get("category"), priority: f.get("priority") ?? "normal", body: f.get("body") });
  if (!p.success) { const i = p.error.issues[0]!; return { ok: false, message: `Check ${String(i.path[0] ?? "the form")}: ${i.message}.` }; }
  const r = await runAdminAction("support.use", undefined, async (ctx) => svc().create({ tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role, schoolName: ctx.tenantName }, p.data));
  if (!r.ok) return { ok: false, message: r.error };
  revalidatePath("/admin/support");
  redirect(`/admin/support/${r.data.id}`);
}

export async function replyAction(_: FormState, f: FormData): Promise<FormState> {
  const id = Id.safeParse(f.get("id")), b = Reply.safeParse({ body: f.get("body") });
  if (!id.success) return { ok: false, message: "Invalid request." };
  if (!b.success) return { ok: false, message: "Write a reply first." };
  const r = await runAdminAction("support.use", undefined, async (ctx) => {
    if (!(await svc().replyAsSchool({ tenantId: ctx.tenantId, userId: ctx.userId, schoolName: ctx.tenantName }, id.data, b.data.body))) throw new UserError("This ticket is closed. Raise a new one.");
  });
  if (!r.ok) return { ok: false, message: r.error };
  revalidatePath(`/admin/support/${id.data}`);
  return { ok: true, message: "Sent. The DronaIQ team has been told." };
}

export async function closeTicketAction(_: FormState, f: FormData): Promise<FormState> {
  const id = Id.safeParse(f.get("id"));
  if (!id.success) return { ok: false, message: "Invalid request." };
  const r = await runAdminAction("support.use", undefined, async (ctx) => { await svc().closeBySchool({ tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role }, id.data); });
  if (!r.ok) return { ok: false, message: r.error };
  revalidatePath(`/admin/support/${id.data}`);
  return { ok: true, message: "Closed. Thank you." };
}
