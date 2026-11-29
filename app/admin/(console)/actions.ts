"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getAdminCommands } from "@/core/wiring";
import { runAdminAction } from "@/lib/admin/server";
import type { FormState } from "@/components/admin/ActionForm";
import type { Capability } from "@/lib/admin/roles";
import type { PluginKey } from "@/lib/plugins/keys";
import type { Actor, AdminCommands } from "@/modules/admin/commands";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { qrSvg } from "@/lib/admin/qr";

const fields = (f: FormData) => Object.fromEntries([...f.entries()].filter(([k]) => !k.startsWith("$ACTION")));
const actor = (c: { tenantId: string; userId: string }): Actor => ({ tenantId: c.tenantId, userId: c.userId });

/** Runs one command under role + plugin enforcement and turns the outcome into a short, safe message. */
async function exec<T>(cap: Capability, plugin: PluginKey | undefined, path: string, okMessage: string, work: (c: AdminCommands, a: Actor) => Promise<T>): Promise<FormState & { data?: T }> {
  const r = await runAdminAction(cap, plugin, (ctx) => work(getAdminCommands(), actor(ctx)));
  if (!r.ok) return { ok: false, message: r.error };
  revalidatePath(path);
  return { ok: true, message: okMessage, data: r.data };
}
const plain = async (r: Promise<FormState & { data?: unknown }>): Promise<FormState> => { const { ok, message } = await r; return { ok, message }; };

// ---- fees -------------------------------------------------------------------------------------------------------------------
export async function recordPaymentAction(_: FormState, f: FormData): Promise<FormState> {
  const r = await exec("fees.write", "fee_recovery", "/admin/fees", "Payment recorded.", (c, a) => c.recordPayment(a, fields(f)));
  if (r.ok && r.data) return { ok: true, message: r.data.replayed ? "Already recorded (duplicate submission ignored)." : r.data.unallocatedPaise > 0 ? "Payment recorded. Part of it is advance credit." : "Payment recorded and allocated to the oldest dues first." };
  return { ok: r.ok, message: r.message };
}
export async function collectRequestAction(_: FormState, f: FormData): Promise<FormState & { upiUri?: string; qr?: string; reference?: string }> {
  const r = await exec("fees.write", "fee_recovery", "/admin/fees", "Collect request created.", (c, a) => c.createCollect(a, fields(f)));
  if (!r.ok || !r.data) return { ok: false, message: r.message };
  return { ok: true, message: `Collect request ${r.data.reference} is valid for 60 minutes.`, upiUri: r.data.upiUri, qr: qrSvg(r.data.upiUri), reference: r.data.reference };
}
export async function promiseAction(_: FormState, f: FormData) { return plain(exec("fees.write", "fee_recovery", "/admin/fees", "Promise noted. Reminders are on hold until that date.", (c, a) => c.setPromise(a, fields(f)))); }
export async function retryTallyAction(): Promise<FormState> {
  const r = await exec("fees.write", "tally_connector", "/admin/fees", "", (c, a) => c.retryTallyDead(a));
  return r.ok ? { ok: true, message: `${r.data} voucher${r.data === 1 ? "" : "s"} queued for retry.` } : { ok: false, message: r.message };
}

// ---- admissions ---------------------------------------------------------------------------------------------------------------
export async function moveLeadAction(_: FormState, f: FormData) { return plain(exec("crm.write", "admission_crm", "/admin/admissions", "Stage updated.", (c, a) => c.moveLead(a, fields(f)))); }

// ---- compliance -------------------------------------------------------------------------------------------------------------
export async function saveDisclosureAction(_: FormState, f: FormData) {
  return plain(exec("cbse.write", "cbse_disclosure", "/admin/compliance", "Disclosure saved.", (c, a) => c.saveDisclosure(a, { ...fields(f), selfAttested: f.get("selfAttested") === "on" })));
}
export async function publishNoticeAction(_: FormState, f: FormData) { return plain(exec("dpdp.write", "dpdp_vault", "/admin/compliance", "Notice published.", (c, a) => c.publishNotice(a, fields(f)))); }
export async function recordConsentAction(_: FormState, f: FormData) { return plain(exec("dpdp.write", "dpdp_vault", "/admin/compliance", "Verifiable parental consent recorded.", (c, a) => c.recordConsent(a, fields(f)))); }
/** Intentionally no plugin: a withdrawal must always be honoured. Role-gated only. */
export async function revokeConsentAction(_: FormState, f: FormData) { return plain(exec("dpdp.write", undefined, "/admin/compliance", "Consent withdrawn and logged.", (c, a) => c.revokeConsent(a, fields(f)))); }
export async function recordApaarAction(_: FormState, f: FormData) { return plain(exec("dpdp.write", "dpdp_vault", "/admin/compliance", "APAAR status saved.", (c, a) => c.recordApaar(a, fields(f)))); }
export async function openBreachAction(_: FormState, f: FormData) {
  return plain(exec("dpdp.breach", "dpdp_vault", "/admin/compliance", "Breach logged. The 72-hour board-notification clock is running.", (c, a) =>
    c.openBreach(a, { summary: f.get("summary"), affected: f.get("affected") || undefined, categories: String(f.get("categories") ?? "").split(",").map((s) => s.trim()).filter(Boolean) })));
}
export async function notifyBoardAction(_: FormState, f: FormData) { return plain(exec("dpdp.breach", "dpdp_vault", "/admin/compliance", "Board notification recorded.", (c, a) => c.notifyBoard(a, fields(f)))); }

// ---- integrations -----------------------------------------------------------------------------------------------------------
/** The token field is write-only: this returns a status message only, never the submitted value. */
export async function saveWhatsAppAction(_: FormState, f: FormData) { return plain(exec("integrations.manage", "whatsapp_hub", "/admin/integrations", "WhatsApp account saved. The token is encrypted and cannot be viewed again.", (c, a) => c.saveWhatsApp(a, fields(f)))); }
export async function setPreferenceAction(_: FormState, f: FormData) {
  return plain(exec("integrations.manage", "whatsapp_hub", "/admin/integrations", "Preference updated.", (c, a) => c.setPreference(a, { eventType: f.get("eventType"), audience: f.get("audience"), enabled: f.get("enabled") === "true" })));
}
export async function admsDeviceStatusAction(_: FormState, f: FormData) { return plain(exec("integrations.manage", "attendance_adms", "/admin/integrations", "Device updated.", (c, a) => c.admsDeviceAction(a, fields(f)))); }
export async function tallyRevokeAction(_: FormState, f: FormData) { return plain(exec("integrations.manage", "tally_connector", "/admin/integrations", "Connector revoked.", (c, a) => c.tallyConnectorAction(a, { connectorId: f.get("connectorId"), action: "revoke" }))); }
export async function gpsRevokeAction(_: FormState, f: FormData) { return plain(exec("integrations.manage", "transport_compliance", "/admin/integrations", "Partner revoked.", (c, a) => c.gpsPartnerAction(a, { partnerId: f.get("partnerId"), action: "revoke" }))); }
export async function vehicleAction(_: FormState, f: FormData) { return plain(exec("transport.manage", "transport_compliance", "/admin/integrations", "Vehicle saved.", (c, a) => c.upsertVehicle(a, fields(f)))); }
export async function staffAction(_: FormState, f: FormData) { return plain(exec("transport.manage", "transport_compliance", "/admin/integrations", "Staff member saved.", (c, a) => c.upsertStaff(a, fields(f)))); }
export async function transportDocAction(_: FormState, f: FormData) { return plain(exec("transport.manage", "transport_compliance", "/admin/integrations", "Document recorded.", (c, a) => c.recordTransportDoc(a, fields(f)))); }

// ---- session ----------------------------------------------------------------------------------------------------------------
export async function signOutAction(): Promise<void> {
  const supabase = await createSupabaseServerClient();
  await supabase.auth.signOut();
  redirect("/login");
}
