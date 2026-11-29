import { call, rows, type Rpc } from "@/lib/db/rpc";
import type { PluginKey } from "@/lib/plugins/keys";

export type LeadStage = "new_enquiry" | "whatsapp_qualified" | "campus_visit" | "documents" | "enrolled" | "lost";
export const PIPELINE: LeadStage[] = ["new_enquiry", "whatsapp_qualified", "campus_visit", "documents", "enrolled"];
export interface CrmDeps { db: Rpc; requirePlugin: (tenantId: string, plugin: PluginKey) => Promise<unknown> }

export function createCrmService({ db, requirePlugin }: CrmDeps) {
  const gate = (t: string) => requirePlugin(t, "admission_crm");
  return {
    /** Turns one `admission.lead.created` event (from the website enquiry block) into a lead. Idempotent per event. */
    async captureFromEvent(tenantId: string, eventId: string) {
      await gate(tenantId);
      return rows<{ lead_id: string; created: boolean }>(await call(db, "crm_capture_lead", { p_event_id: eventId }))[0]!;
    },
    async moveStage(a: { tenantId: string; leadId: string; to: LeadStage; actorId?: string }) {
      await gate(a.tenantId);
      return call<LeadStage>(db, "crm_move_stage", { p_tenant_id: a.tenantId, p_lead_id: a.leadId, p_to: a.to, p_actor: a.actorId ?? null });
    },
  };
}
