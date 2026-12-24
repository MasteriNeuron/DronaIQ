import { call, rows, type Rpc } from "@/lib/db/rpc";
import { formatPaise } from "@/lib/pricing/engine";
import type { Audience, NotifyRequest, DispatchOutcome } from "@/core/notifications/types";
import type { EventHandler } from "./processor";

type Notify = (r: NotifyRequest) => Promise<DispatchOutcome[]>;
const str = (v: unknown, fallback = "") => (typeof v === "string" ? v : fallback);

/**
 * Event -> action wiring. Modules emit events; this file is the single place that decides which become messages, and it
 * only ever talks to core/notifications, never to a channel.
 */
export function buildHandlers(deps: { db: Rpc; notify: Notify; captureLead: (tenantId: string, eventId: string) => Promise<unknown> }): Record<string, EventHandler> {
  const { db, notify } = deps;
  const handlers: Record<string, EventHandler> = {
    "admission.lead.created": async (ev) => { await deps.captureLead(ev.tenant_id, ev.id); },

    "fee.overdue": async (ev) => {
      const p = ev.payload;
      await notify({
        tenantId: ev.tenant_id, eventType: "fee.overdue", audience: "parent", recipientPhone: str(p.guardian_phone), studentId: str(p.student_id),
        variables: [str(p.guardian_name, "Parent"), str(p.invoice_no), formatPaise(Number(p.balance_paise ?? 0)), str(p.due_date), str(p.stage)],
        idempotencyKey: `event:${ev.id}`,
      });
    },

    // Parent receipt (only if the school opted in via Event Notification Preferences); the Tally voucher is queued by the database trigger itself.
    "fee.payment.received": async (ev) => {
      if (!str(ev.payload.guardian_phone)) return;
      await notify({ tenantId: ev.tenant_id, eventType: "fee.payment.received", audience: "parent", recipientPhone: str(ev.payload.guardian_phone), studentId: str(ev.payload.student_id),
        variables: [str(ev.payload.guardian_name, "Parent"), str(ev.payload.student_name), formatPaise(Number(ev.payload.amount_paise ?? 0))], idempotencyKey: `event:${ev.id}` });
    },
    "fee.demand.generated": async (ev) => {
      await notify({ tenantId: ev.tenant_id, eventType: "fee.demand.generated", audience: "principal",
        variables: [str(ev.payload.period_label), String(ev.payload.created ?? 0)], idempotencyKey: `event:${ev.id}` });
    },
    "fee.payment.reversed": async (ev) => {
      await notify({ tenantId: ev.tenant_id, eventType: "fee.payment.reversed", audience: "principal",
        variables: [str(ev.payload.payment_id), formatPaise(Number(ev.payload.amount_paise ?? 0))], idempotencyKey: `event:${ev.id}` });
    },
    "fee.waiver.applied": async (ev) => {
      await notify({ tenantId: ev.tenant_id, eventType: "fee.waiver.applied", audience: "principal",
        variables: [str(ev.payload.waiver_type), formatPaise(Number(ev.payload.amount_paise ?? 0))], idempotencyKey: `event:${ev.id}` });
    },
    "fee.adjustment.applied": async (ev) => {
      await notify({ tenantId: ev.tenant_id, eventType: "fee.adjustment.applied", audience: "principal",
        variables: [str(ev.payload.adjustment_type), formatPaise(Number(ev.payload.amount_paise ?? 0))], idempotencyKey: `event:${ev.id}` });
    },
    "fee.reconciliation.completed": async (ev) => {
      await notify({ tenantId: ev.tenant_id, eventType: "fee.reconciliation.completed", audience: "principal",
        variables: [str(ev.payload.provider), String(ev.payload.discrepancies ?? 0)], idempotencyKey: `event:${ev.id}` });
    },

    // Biometric punches are already stored and attendance marked inside the database; the event exists for downstream plugins.
    "attendance.punch.received": async () => undefined,

    "transport.document.expiring": async (ev) => {
      await notify({ tenantId: ev.tenant_id, eventType: "transport.document.expiring", audience: "principal",
        variables: [str(ev.payload.doc_type).replace(/_/g, " "), str(ev.payload.subject), String(ev.payload.days_left ?? ""), str(ev.payload.expires_on).slice(0, 10)], idempotencyKey: `event:${ev.id}` });
    },

    "transport.speed.violation": async (ev) => {
      await notify({ tenantId: ev.tenant_id, eventType: "transport.speed.violation", audience: "principal",
        variables: [str(ev.payload.vehicle), String(ev.payload.max_speed_kmph ?? ""), str(ev.payload.day)], idempotencyKey: `event:${ev.id}` });
    },

    "tally.sync.dead": async (ev) => {
      await notify({ tenantId: ev.tenant_id, eventType: "tally.sync.dead", audience: "principal", variables: [str(ev.payload.kind)], idempotencyKey: `event:${ev.id}` });
    },

    "certificate.expiring": async (ev) => {
      await notify({ tenantId: ev.tenant_id, eventType: "certificate.expiring", audience: "principal",
        variables: [str(ev.payload.label), String(ev.payload.days_remaining ?? ""), str(ev.payload.expiry_date).slice(0, 10)], idempotencyKey: `event:${ev.id}` });
    },

    // Module 25 (Documents & Certificates) outbox consumers — idempotent, routed exclusively through core/notifications.
    "certificate.requested": async (ev) => {
      await notify({ tenantId: ev.tenant_id, eventType: "certificate.requested", audience: "principal",
        variables: [str(ev.payload.type_code), str(ev.payload.category), str(ev.payload.status)], idempotencyKey: `event:${ev.id}` });
    },
    "certificate.clearance_requested": async (ev) => {
      const depts = Array.isArray(ev.payload.departments) ? ev.payload.departments.join(", ") : "";
      await notify({ tenantId: ev.tenant_id, eventType: "certificate.clearance_requested", audience: "principal",
        variables: [str(ev.payload.request_id), depts], idempotencyKey: `event:${ev.id}` });
    },
    "certificate.issued": async (ev) => {
      await notify({ tenantId: ev.tenant_id, eventType: "certificate.issued", audience: "principal",
        variables: [str(ev.payload.type_code), str(ev.payload.serial_no)], idempotencyKey: `event:${ev.id}` });
    },
    "certificate.cancelled": async (ev) => {
      await notify({ tenantId: ev.tenant_id, eventType: "certificate.cancelled", audience: "principal",
        variables: [str(ev.payload.original_serial_no)], idempotencyKey: `event:${ev.id}` });
    },
    "certificate.reissued": async (ev) => {
      await notify({ tenantId: ev.tenant_id, eventType: "certificate.reissued", audience: "principal",
        variables: [str(ev.payload.type_code), str(ev.payload.serial_no)], idempotencyKey: `event:${ev.id}` });
    },

    // Module 25 document vault: expiry reminders to the principal. The database emits each window once (documents, expiry date, lead days).
    "document.expiring": async (ev) => {
      await notify({ tenantId: ev.tenant_id, eventType: "document.expiring", audience: "principal",
        variables: [str(ev.payload.title), str(ev.payload.category), String(ev.payload.days_left ?? ""), str(ev.payload.expires_on).slice(0, 10)], idempotencyKey: `event:${ev.id}` });
    },
    "document.expired": async (ev) => {
      await notify({ tenantId: ev.tenant_id, eventType: "document.expired", audience: "principal",
        variables: [str(ev.payload.title), str(ev.payload.category), str(ev.payload.expires_on).slice(0, 10)], idempotencyKey: `event:${ev.id}` });
    },

    "dpdp.student.turning_eighteen": async (ev) => {
      await notify({ tenantId: ev.tenant_id, eventType: "dpdp.student.turning_eighteen", audience: "principal",
        variables: [str(ev.payload.class_label), str(ev.payload.turns_18_on)], idempotencyKey: `event:${ev.id}` });
    },

    "dpdp.breach.opened": async (ev) => {
      await notify({ tenantId: ev.tenant_id, eventType: "dpdp.breach.opened", audience: "principal", variables: ["72h Board report clock started"], idempotencyKey: `event:${ev.id}` });
    },

    // Module 10 (Results & Report Cards) outbox consumers — idempotent, routed via core/notifications.
    "result.calculated": async (ev) => {
      await notify({ tenantId: ev.tenant_id, eventType: "result.calculated", audience: "principal",
        variables: [str(ev.payload.batch_id), String(ev.payload.student_count ?? "")], idempotencyKey: `event:${ev.id}` });
    },
    "result.submitted_for_moderation": async (ev) => {
      await notify({ tenantId: ev.tenant_id, eventType: "result.submitted_for_moderation", audience: "principal",
        variables: [str(ev.payload.batch_id)], idempotencyKey: `event:${ev.id}` });
    },
    "result.approved": async (ev) => {
      await notify({ tenantId: ev.tenant_id, eventType: "result.approved", audience: "principal",
        variables: [str(ev.payload.batch_id)], idempotencyKey: `event:${ev.id}` });
    },
    "result.published": async (ev) => {
      await notify({ tenantId: ev.tenant_id, eventType: "result.published", audience: "principal",
        variables: [str(ev.payload.batch_id), String(ev.payload.count ?? "")], idempotencyKey: `event:${ev.id}` });
    },
    "result.amended": async (ev) => {
      await notify({ tenantId: ev.tenant_id, eventType: "result.amended", audience: "principal",
        variables: [str(ev.payload.batch_id), String(ev.payload.count ?? "")], idempotencyKey: `event:${ev.id}` });
    },
    "report_card.generated": async (ev) => {
      await notify({ tenantId: ev.tenant_id, eventType: "report_card.generated", audience: "principal",
        variables: [str(ev.payload.report_card_version_id), String(ev.payload.version_number ?? "")], idempotencyKey: `event:${ev.id}` });
    },
    "report_card.reissued": async (ev) => {
      await notify({ tenantId: ev.tenant_id, eventType: "report_card.reissued", audience: "principal",
        variables: [str(ev.payload.report_card_version_id), String(ev.payload.version_number ?? "")], idempotencyKey: `event:${ev.id}` });
    },

    // The 48-hour notice only counts once it was actually delivered; otherwise the erasure stays "scheduled" for the school to handle.
    "dpdp.erasure.notice": async (ev) => {
      const out = await notify({ tenantId: ev.tenant_id, eventType: "dpdp.erasure.notice", audience: "parent", recipientPhone: str(ev.payload.guardian_phone),
        variables: [str(ev.payload.due_on)], idempotencyKey: `event:${ev.id}` });
      if (out.some((o) => o.status === "sent" || o.status === "duplicate")) {
        await call(db, "dpdp_mark_erasure_notified", { p_tenant_id: ev.tenant_id, p_erasure_id: str(ev.payload.erasure_id) });
      }
    },
  };

  const activityEvents = [
    "activities.event.created",
    "activities.event.updated",
    "activities.event.approved",
    "activities.event.rejected",
    "activities.event.registration_open",
    "activities.event.completed",
    "activities.event.cancelled",
    "activities.event.participation_registered",
    "activities.event.participation_cancelled",
    "activities.event.participation_event_cancelled",
    "activities.event.attendance_recorded",
    "activities.event.award_recorded",
    "activities.event.fee_paid",
    "activities.event.waitlist_promoted",
    "activities.event.guardian_consent",
    "activities.event.guardian_consent.granted",
    "activities.event.guardian_consent.revoked",
    "activities.event.guardian_consent_revoked",
    "activities.event.certificate_requested",
    "activities.event.certificate_failed",
    "activities.event.reminder",
    "activities.event.rescheduled",
  ];

  for (const eventType of activityEvents) {
    handlers[eventType] = async (ev) => {
      const recipients = rows<{
        audience: Audience;
        recipient_phone: string | null;
        student_id: string | null;
        target_key: string;
        variables: string[];
      }>(await call(db, "activities_event_notification_v1", {
        p_tenant_id: ev.tenant_id,
        p_event_id: str(ev.payload.event_id),
        p_participation_id: str(ev.payload.participation_id) || null,
        p_event_type: ev.event_type,
      }));

      for (const recipient of recipients) {
        await notify({
          tenantId: ev.tenant_id,
          eventType: ev.event_type,
          audience: recipient.audience,
          recipientPhone: recipient.recipient_phone ?? undefined,
          studentId: recipient.student_id ?? undefined,
          variables: recipient.variables,
          idempotencyKey: `event:${ev.id}:${recipient.audience}:${recipient.target_key}`,
        });
      }
    };
  }

  return handlers;
}
