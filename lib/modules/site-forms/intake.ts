import { createHash } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { PublicSubmission } from "./schemas";

export type IntakeOutcome =
  | { kind: "accepted"; submissionId: string; replayed: boolean }
  | { kind: "rejected"; reason: string }           // spam or flood: shown to the person as "received" so bots learn nothing, and nothing is sent on
  | { kind: "invalid"; message: string }
  | { kind: "not_found" }
  | { kind: "unavailable" };

export interface IntakeInput {
  tenantId: string; formKey: string; idempotencyKey: string; submission: PublicSubmission; referrerHost: string | null; ipHash: string | null;
}

/** A stable key for a post that carries none: the same form and answers on the same UTC day are one enquiry. */
export function derivedIdempotencyKey(tenantId: string, formKey: string, fields: Record<string, unknown>, day = new Date().toISOString().slice(0, 10)): string {
  const canon = JSON.stringify(Object.keys(fields).sort().map((k) => [k, fields[k]]));
  return createHash("sha256").update(`${tenantId}|${formKey}|${day}|${canon}`).digest("hex").slice(0, 40);
}

/** The ONE path from a public post to the database. Validation, consent, attribution, abuse control and the CRM event are decided there, in one transaction. */
export async function receiveSubmission(db: Pick<SupabaseClient, "rpc">, i: IntakeInput): Promise<IntakeOutcome> {
  const s = i.submission;
  const { data, error } = await db.rpc("site_form_receive", {
    p_tenant: i.tenantId, p_form_key: i.formKey, p_idem: i.idempotencyKey, p_fields: s.fields, p_consents: s.consents, p_utm: s.utm, p_attribution: s.attribution,
    p_page_slug: s.page ?? null, p_referrer_host: i.referrerHost, p_ip_hash: i.ipHash, p_trap: (s.website ?? "") !== "", p_dwell_ms: s.dwell_ms ?? null,
  });
  if (error) {
    const code = (error as { code?: string }).code;
    if (code === "22023") return { kind: "invalid", message: String(error.message ?? "Please check the form.").replace(/^consent_required: /, "A required consent was not given: ") };
    if (code === "P0404") return { kind: "not_found" };
    return { kind: "unavailable" };
  }
  const r = data as { status?: string; reason?: string; submission_id?: string; replayed?: boolean } | null;
  if (r?.status === "rejected") return { kind: "rejected", reason: r.reason ?? "rejected" };
  if (r?.submission_id) return { kind: "accepted", submissionId: r.submission_id, replayed: r.replayed === true };
  return { kind: "unavailable" };
}
