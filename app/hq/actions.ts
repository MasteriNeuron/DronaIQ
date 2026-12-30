"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireHqPermission } from "@/lib/hq/server";
import { createAdminClient } from "@/lib/supabase/admin";
import type { FormState } from "@/components/admin/ActionForm";
import { PLAN_IDS, PLANS, SELLABLE_ADDONS, ADDON_LABEL, pluginsFor } from "@/lib/plans/catalog";

const Id = z.string().uuid();
const fail = (message: string): FormState => ({ ok: false, message });
const done = (message: string): FormState => { revalidatePath("/hq"); revalidatePath("/hq/schools"); return { ok: true, message }; };
const clean = (e: { message: string } | null) => (e ? (/forbidden/.test(e.message) ? "Not allowed." : /tenant not found/.test(e.message) ? "School not found." : e.message.slice(0, 160)) : null);

export async function setStatusAction(_: FormState, f: FormData): Promise<FormState> {
  const admin = await requireHqPermission(f.get("status") === "suspended" ? "hq:schools.suspend" : "hq:schools.manage");
  const p = z.object({ tenantId: Id, status: z.enum(["trial", "active", "suspended"]) }).safeParse({ tenantId: f.get("tenantId"), status: f.get("status") });
  if (!p.success) return fail("Choose a valid status.");
  const { error } = await createAdminClient().rpc("hq_set_tenant_status", { p_actor: admin.id, p_tenant_id: p.data.tenantId, p_status: p.data.status });
  return clean(error) ? fail(clean(error)!) : done(`Status set to ${p.data.status}.`);
}

export async function extendTrialAction(_: FormState, f: FormData): Promise<FormState> {
  const admin = await requireHqPermission("hq:billing.manage");
  const p = z.object({ tenantId: Id, days: z.coerce.number().int().min(1).max(365) }).safeParse({ tenantId: f.get("tenantId"), days: f.get("days") });
  if (!p.success) return fail("Enter 1 to 365 days.");
  const { data, error } = await createAdminClient().rpc("hq_extend_trial", { p_actor: admin.id, p_tenant_id: p.data.tenantId, p_days: p.data.days });
  return clean(error) ? fail(clean(error)!) : done(`Trial now runs until ${String(data).slice(0, 10)}.`);
}

export async function setPluginAction(_: FormState, f: FormData): Promise<FormState> {
  const admin = await requireHqPermission("hq:schools.manage");
  const p = z.object({ tenantId: Id, plugin: z.enum(SELLABLE_ADDONS as unknown as [string, ...string[]]), enabled: z.enum(["true", "false"]) })
    .safeParse({ tenantId: f.get("tenantId"), plugin: f.get("plugin"), enabled: f.get("enabled") });
  if (!p.success) return fail("Invalid add-on.");
  const { error } = await createAdminClient().rpc("hq_set_plugin", { p_actor: admin.id, p_tenant_id: p.data.tenantId, p_plugin: p.data.plugin, p_enabled: p.data.enabled === "true" });
  return clean(error) ? fail(clean(error)!) : done(`${ADDON_LABEL[p.data.plugin as keyof typeof ADDON_LABEL] ?? p.data.plugin} ${p.data.enabled === "true" ? "switched on" : "switched off"}.`);
}

/** Puts a school on a plan: exactly that plan's add-ons are switched on (no end date), the other sellable ones off. */
export async function applyPlanAction(_: FormState, f: FormData): Promise<FormState> {
  const admin = await requireHqPermission("hq:billing.manage");
  const p = z.object({ tenantId: Id, plan: z.enum(PLAN_IDS), board: z.string().max(20).optional() })
    .safeParse({ tenantId: f.get("tenantId"), plan: f.get("plan"), board: f.get("board") ?? undefined });
  if (!p.success) return fail("Choose a plan.");
  const plugins = pluginsFor(p.data.plan, p.data.board);
  const { error } = await createAdminClient().rpc("hq_apply_plan", { p_actor: admin.id, p_tenant_id: p.data.tenantId, p_plan: p.data.plan, p_plugins: plugins });
  return clean(error) ? fail(clean(error)!) : done(`Plan set to ${PLANS[p.data.plan].name}: ${plugins.length} add-ons on.`);
}

export async function creditWalletAction(_: FormState, f: FormData): Promise<FormState> {
  const admin = await requireHqPermission("hq:billing.manage");
  const p = z.object({ tenantId: Id, amount: z.coerce.number().int().min(1).max(10_000_000), utr: z.string().trim().min(6).max(40).regex(/^[A-Za-z0-9-]+$/), note: z.string().trim().max(200).default("") })
    .safeParse({ tenantId: f.get("tenantId"), amount: f.get("amount"), utr: f.get("utr"), note: f.get("note") ?? "" });
  if (!p.success) return fail("Enter an amount and a UTR (6+ letters or digits).");
  const { data, error } = await createAdminClient().rpc("hq_credit_wallet", { p_actor: admin.id, p_tenant_id: p.data.tenantId, p_amount: p.data.amount, p_utr: p.data.utr, p_note: p.data.note });
  if (clean(error)) return fail(clean(error)!);
  const row = (Array.isArray(data) ? data[0] : data) as { balance_after?: number; replayed?: boolean } | null;
  return done(row?.replayed ? "That UTR was already credited. Nothing changed." : `Credited. New balance ${Number(row?.balance_after ?? 0).toLocaleString("en-IN")}.`);
}

/** Aira bought as an add-on: on the website only, or on the website and portals. Applying a plan without Aira leaves it on. */
export async function setAiraAction(_: FormState, f: FormData): Promise<FormState> {
  const admin = await requireHqPermission("hq:aira.manage");
  const p = z.object({ tenantId: Id, scope: z.enum(["website", "complete", "off"]) }).safeParse({ tenantId: f.get("tenantId"), scope: f.get("scope") });
  if (!p.success) return fail("Invalid choice.");
  const { error } = await createAdminClient().rpc("hq_set_aira", { p_actor: admin.id, p_tenant_id: p.data.tenantId, p_scope: p.data.scope });
  return clean(error) ? fail(clean(error)!) : done(p.data.scope === "off" ? "Aira switched off." : `Aira switched on (${p.data.scope === "website" ? "website only" : "website and portals"}).`);
}
