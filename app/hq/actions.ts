"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requirePlatformAdmin } from "@/lib/hq/server";
import { createAdminClient } from "@/lib/supabase/admin";
import type { FormState } from "@/components/admin/ActionForm";

const Id = z.string().uuid();
const fail = (message: string): FormState => ({ ok: false, message });
const done = (message: string): FormState => { revalidatePath("/hq"); revalidatePath("/hq/schools"); return { ok: true, message }; };
const clean = (e: { message: string } | null) => (e ? (/forbidden/.test(e.message) ? "Not allowed." : /tenant not found/.test(e.message) ? "School not found." : e.message.slice(0, 160)) : null);

export async function setStatusAction(_: FormState, f: FormData): Promise<FormState> {
  const admin = await requirePlatformAdmin();
  const p = z.object({ tenantId: Id, status: z.enum(["trial", "active", "suspended"]) }).safeParse({ tenantId: f.get("tenantId"), status: f.get("status") });
  if (!p.success) return fail("Choose a valid status.");
  const { error } = await createAdminClient().rpc("hq_set_tenant_status", { p_actor: admin.id, p_tenant_id: p.data.tenantId, p_status: p.data.status });
  return clean(error) ? fail(clean(error)!) : done(`Status set to ${p.data.status}.`);
}

export async function extendTrialAction(_: FormState, f: FormData): Promise<FormState> {
  const admin = await requirePlatformAdmin();
  const p = z.object({ tenantId: Id, days: z.coerce.number().int().min(1).max(365) }).safeParse({ tenantId: f.get("tenantId"), days: f.get("days") });
  if (!p.success) return fail("Enter 1 to 365 days.");
  const { data, error } = await createAdminClient().rpc("hq_extend_trial", { p_actor: admin.id, p_tenant_id: p.data.tenantId, p_days: p.data.days });
  return clean(error) ? fail(clean(error)!) : done(`Trial now runs until ${String(data).slice(0, 10)}.`);
}

export async function setPluginAction(_: FormState, f: FormData): Promise<FormState> {
  const admin = await requirePlatformAdmin();
  const p = z.object({ tenantId: Id, plugin: z.enum(["fee_recovery", "principal_pulse", "admission_crm", "parent_ai", "whatsapp_hub"]), enabled: z.enum(["true", "false"]) })
    .safeParse({ tenantId: f.get("tenantId"), plugin: f.get("plugin"), enabled: f.get("enabled") });
  if (!p.success) return fail("Invalid add-on.");
  const { error } = await createAdminClient().rpc("hq_set_plugin", { p_actor: admin.id, p_tenant_id: p.data.tenantId, p_plugin: p.data.plugin, p_enabled: p.data.enabled === "true" });
  return clean(error) ? fail(clean(error)!) : done(`${p.data.plugin} ${p.data.enabled === "true" ? "enabled" : "disabled"}.`);
}

export async function creditWalletAction(_: FormState, f: FormData): Promise<FormState> {
  const admin = await requirePlatformAdmin();
  const p = z.object({ tenantId: Id, amount: z.coerce.number().int().min(1).max(10_000_000), utr: z.string().trim().min(6).max(40).regex(/^[A-Za-z0-9-]+$/), note: z.string().trim().max(200).default("") })
    .safeParse({ tenantId: f.get("tenantId"), amount: f.get("amount"), utr: f.get("utr"), note: f.get("note") ?? "" });
  if (!p.success) return fail("Enter an amount and a UTR (6+ letters or digits).");
  const { data, error } = await createAdminClient().rpc("hq_credit_wallet", { p_actor: admin.id, p_tenant_id: p.data.tenantId, p_amount: p.data.amount, p_utr: p.data.utr, p_note: p.data.note });
  if (clean(error)) return fail(clean(error)!);
  const row = (Array.isArray(data) ? data[0] : data) as { balance_after?: number; replayed?: boolean } | null;
  return done(row?.replayed ? "That UTR was already credited. Nothing changed." : `Credited. New balance ${Number(row?.balance_after ?? 0).toLocaleString("en-IN")}.`);
}
