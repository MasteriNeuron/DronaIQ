import { call, type Rpc } from "@/lib/db/rpc";
import type { PluginKey } from "@/lib/plugins/keys";

export type ConsentPurpose = "educational_safety" | "website_media" | "promotional_comms";
export interface VaultDeps { db: Rpc; requirePlugin: (tenantId: string, plugin: PluginKey) => Promise<unknown> }

/** Purposes that are NOT covered by the school's educational/safety exemption and need their own toggle. */
export const NON_EXEMPT_PURPOSES: ConsentPurpose[] = ["website_media", "promotional_comms"];

export function createVaultService({ db, requirePlugin }: VaultDeps) {
  const gate = (t: string) => requirePlugin(t, "dpdp_vault");
  return {
    async publishNotice(a: { tenantId: string; purpose: ConsentPurpose; summary: string; textSha256: string }) {
      await gate(a.tenantId);
      return call<string>(db, "dpdp_publish_notice", { p_tenant_id: a.tenantId, p_purpose: a.purpose, p_summary: a.summary, p_text_sha256: a.textSha256 });
    },
    async grantConsent(a: { tenantId: string; studentId: string; purpose: ConsentPurpose; noticeVersionId: string; guardianName: string; relation: string;
      method: "otp_phone" | "digilocker_token" | "school_record" | "in_person"; verificationRef?: string; actorId?: string }) {
      await gate(a.tenantId);
      return call<string>(db, "dpdp_record_consent", { p_tenant_id: a.tenantId, p_student_id: a.studentId, p_purpose: a.purpose, p_notice_version_id: a.noticeVersionId,
        p_guardian_name: a.guardianName, p_guardian_relation: a.relation, p_method: a.method, p_verification_ref: a.verificationRef ?? null, p_actor: a.actorId ?? null });
    },
    /** One-click revocation. Deliberately NOT entitlement-gated: a parent's withdrawal must be honoured even if the school's plan lapses. */
    async revokeConsent(a: { tenantId: string; studentId: string; purpose: ConsentPurpose; reason?: string; actorId?: string }) {
      return call<boolean>(db, "dpdp_revoke_consent", { p_tenant_id: a.tenantId, p_student_id: a.studentId, p_purpose: a.purpose, p_reason: a.reason ?? null, p_actor: a.actorId ?? null });
    },
    async hasConsent(tenantId: string, studentId: string, purpose: ConsentPurpose) {
      await gate(tenantId);
      return call<boolean>(db, "dpdp_has_consent", { p_tenant_id: tenantId, p_student_id: studentId, p_purpose: purpose });
    },
    async markAlumni(a: { tenantId: string; studentId: string; leftOn: string; retentionYears?: number; actorId?: string }) {
      await gate(a.tenantId);
      return call<string>(db, "dpdp_mark_alumni", { p_tenant_id: a.tenantId, p_student_id: a.studentId, p_left_on: a.leftOn, p_retention_years: a.retentionYears ?? 1, p_actor: a.actorId ?? null });
    },
    async completeErasure(a: { tenantId: string; erasureId: string; actorId?: string }) {
      await gate(a.tenantId);
      return call<boolean>(db, "dpdp_complete_erasure", { p_tenant_id: a.tenantId, p_erasure_id: a.erasureId, p_actor: a.actorId ?? null });
    },
    /** REFUSED / NOGEN flags archive the refusal itself; GENERATED needs a 12-digit APAAR id (all enforced by the database). */
    async recordApaar(a: { tenantId: string; studentId: string; flag: "GENERATED" | "REFUSED" | "NOGEN" | "PENDING"; apaarId?: string; refusalArchiveKey?: string; actorId?: string }) {
      await gate(a.tenantId);
      return call<string>(db, "dpdp_record_apaar", { p_tenant_id: a.tenantId, p_student_id: a.studentId, p_flag: a.flag, p_apaar_id: a.apaarId ?? null, p_refusal_ref: a.refusalArchiveKey ?? null, p_actor: a.actorId ?? null });
    },
    async openBreach(a: { tenantId: string; summary: string; categories: string[]; affected?: number; detectedAt?: string; actorId?: string }) {
      await gate(a.tenantId);
      return call<string>(db, "dpdp_open_breach", { p_tenant_id: a.tenantId, p_summary: a.summary, p_categories: a.categories, p_affected: a.affected ?? null, p_detected_at: a.detectedAt ?? new Date().toISOString(), p_actor: a.actorId ?? null });
    },
    async notifyBoard(a: { tenantId: string; breachId: string; actorId?: string }) {
      await gate(a.tenantId);
      return call<boolean>(db, "dpdp_breach_notify_board", { p_tenant_id: a.tenantId, p_breach_id: a.breachId, p_actor: a.actorId ?? null });
    },
    /** Daily: Class-12 age-18 alerts + alumni erasures that have reached the end of retention. */
    async runDaily(tenantId: string, asOf: string) {
      await gate(tenantId);
      const alerts = await call<number>(db, "dpdp_emit_age18_alerts", { p_tenant_id: tenantId, p_as_of: asOf, p_window_days: 60 });
      const erasures = await call<number>(db, "dpdp_schedule_erasures", { p_tenant_id: tenantId, p_as_of: asOf });
      return { age18Alerts: Number(alerts), erasuresScheduled: Number(erasures) };
    },
  };
}
