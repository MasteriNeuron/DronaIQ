import { call, type Rpc } from "@/lib/db/rpc";
import type { z } from "zod";
import type { saveFormInput, campaignInput } from "./schemas";

export interface Actor { tenantId: string; userId: string }
const a = (c: Actor) => ({ p_actor: c.userId, p_tenant: c.tenantId });

/** Staff side of the forms module (migration 069). Rules, permissions and audit live in the database. */
export function createSiteFormsService(db: Rpc) {
  return {
    list: (c: Actor) => call<unknown[]>(db, "site_form_list", a(c)),
    saveDraft: (c: Actor, i: z.infer<typeof saveFormInput>) =>
      call<string>(db, "site_form_save_draft", { ...a(c), p_form_key: i.form_key, p_name: i.name, p_purpose: i.purpose, p_schema: { fields: i.fields }, p_consents: i.consents }),
    publish: (c: Actor, version: string) => call<number>(db, "site_form_publish", { ...a(c), p_version: version }),
    retire: (c: Actor, form: string) => call<void>(db, "site_form_retire", { ...a(c), p_form: form }),
    saveCampaign: (c: Actor, i: z.infer<typeof campaignInput>) =>
      call<string>(db, "site_campaign_upsert", { ...a(c), p_key: i.key, p_name: i.name, p_channel: i.channel, p_active: i.active, p_starts: i.starts_on ?? null, p_ends: i.ends_on ?? null }),
    campaigns: (c: Actor) => call<unknown[]>(db, "site_campaign_list", a(c)),
    report: (c: Actor, from: string, to: string) => call<Record<string, unknown>>(db, "site_attribution_report", { ...a(c), p_from: from, p_to: to }),
    health: (c: Actor) => call<Record<string, unknown>>(db, "site_enquiry_health", a(c)),
    requeueFailed: (c: Actor, limit = 50) => call<number>(db, "site_enquiry_requeue_failed", { ...a(c), p_limit: limit }),
    submission: (c: Actor, id: string) => call<Record<string, unknown>>(db, "site_submission_get", { ...a(c), p_submission: id }),
    /** Scheduled: make receipts agree with the outbox, then erase answers whose retention date has passed. Safe to repeat. */
    runMaintenance: async (limit = 200) => ({
      ...(await call<{ failed: number; delivered: number }>(db, "site_enquiry_reconcile", { p_limit: limit })),
      purged: await call<number>(db, "site_form_data_purge", { p_limit: 500 }),
    }),
    publicForm: (tenantId: string, formKey: string) => call<Record<string, unknown> | null>(db, "site_public_form", { p_tenant: tenantId, p_form_key: formKey }),
  };
}
