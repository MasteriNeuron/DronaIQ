import { call, type Rpc } from "@/lib/db/rpc";
import type { AdmissionHandoff, AdmissionsPorts } from "./ports";

type Claimed = { id: string; tenant_id: string; application_id: string; payload: AdmissionHandoff; idempotency_key: string };
type ClaimedMsg = { id: string; tenant_id: string; application_id: string | null; lead_id: string | null; template_key: string; params: Record<string, unknown>; idempotency_key: string };
const safe = (e: unknown) => (e instanceof Error ? e.message : "failed").slice(0, 200);

/**
 * Background work. Every unit is claimed with a lease in the database, so two workers never take the same row, and every outcome is
 * written back; a port that is not wired makes the row wait and retry (never silently succeed).
 */
export function createAdmissionsWorkers(db: Rpc, ports: AdmissionsPorts) {
  return {
    async handoffs(limit = 20) {
      const rows = await call<Claimed[]>(db, "admission_handoff_claim", { p_limit: limit, p_lease_seconds: 120 });
      const out = { claimed: rows.length, enrolled: 0, retried: 0, dead: 0, unavailable: 0 };
      for (const h of rows) {
        try {
          const r = await ports.sis.enrol({ tenantId: h.tenant_id, idempotencyKey: h.idempotency_key, handoff: h.payload });
          if (r.state === "enrolled") { await call(db, "admission_handoff_complete", { p_tenant: h.tenant_id, p_handoff: h.id, p_student: r.studentId }); out.enrolled++; }
          else if (r.state === "rejected") { await call(db, "admission_handoff_fail", { p_tenant: h.tenant_id, p_handoff: h.id, p_error: r.reason, p_permanent: true }); out.dead++; }
          else { await call(db, "admission_handoff_fail", { p_tenant: h.tenant_id, p_handoff: h.id, p_error: "student service unavailable", p_permanent: false }); out.unavailable++; }
        } catch (e) { await call(db, "admission_handoff_fail", { p_tenant: h.tenant_id, p_handoff: h.id, p_error: safe(e), p_permanent: false }).catch(() => undefined); out.retried++; }
      }
      return out;
    },
    async messages(limit = 50) {
      const rows = await call<ClaimedMsg[]>(db, "admission_comms_claim", { p_limit: limit, p_lease_seconds: 120 });
      const out = { claimed: rows.length, sent: 0, skipped: 0, retried: 0, failed: 0 };
      for (const m of rows) {
        let outcome: "sent" | "skipped" | "retry" | "failed" = "retry", error: string | undefined;
        try {
          const r = await ports.comms.send({ tenantId: m.tenant_id, templateKey: m.template_key, applicationId: m.application_id, leadId: m.lead_id, params: m.params, idempotencyKey: m.idempotency_key });
          if (r.state === "sent") outcome = "sent"; else if (r.state === "skipped") { outcome = "skipped"; error = r.reason; }
          else if (r.state === "failed") { outcome = r.permanent ? "failed" : "retry"; error = r.reason; } else error = "messaging service unavailable";
        } catch (e) { error = safe(e); }
        await call(db, "admission_comms_result", { p_tenant: m.tenant_id, p_id: m.id, p_outcome: outcome, p_error: error ?? null });
        if (outcome === "sent") out.sent++; else if (outcome === "skipped") out.skipped++; else if (outcome === "failed") out.failed++; else out.retried++;
      }
      return out;
    },
    offersExpire: (limit = 100) => call<number>(db, "admission_offers_expire", { p_limit: limit }),
    privacySweep: (limit = 200) => call<Record<string, unknown>>(db, "admission_privacy_sweep", { p_limit: limit }),
    async runAll() {
      const offersExpired = await this.offersExpire(), handoffs = await this.handoffs(), messages = await this.messages(), privacy = await this.privacySweep();
      return { offersExpired, handoffs, messages, privacy };
    },
  };
}
