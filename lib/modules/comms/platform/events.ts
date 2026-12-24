import { z } from "zod";
import { call, type Rpc } from "@/lib/db/rpc";
import type { DomainEventRow, EventHandler } from "@/core/events/processor";

/**
 * Versioned event contracts consumed by the communication platform. Event types cannot contain digits (domain_events_type_format), so the
 * version is `payload.schema_version`. Every consumer is idempotent: the outbox dedupe key is derived from the event id.
 */
const notifyRequested = z.object({
  schema_version: z.literal(1), template_key: z.string().regex(/^[a-z][a-z0-9_.]{1,63}$/), category: z.enum(["critical", "transactional", "service", "promotional"]),
  channels: z.array(z.enum(["in_app", "email", "sms", "whatsapp", "push"])).min(1).max(5), locale: z.string().regex(/^[a-z]{2}(-[A-Z]{2})?$/).default("en"),
  recipients: z.array(z.object({ kind: z.enum(["user", "guardian"]), id: z.string().uuid() })).min(1).max(500), variables: z.record(z.string(), z.union([z.string().max(1000), z.number()])).default({}),
  source: z.string().max(60).default("event"),
}).strict();

const transportEmergency = z.object({
  schema_version: z.literal(1), incident_id: z.string().min(1).max(80), route_id: z.string().uuid(), title: z.string().min(1).max(160), body: z.string().min(1).max(1000), severity: z.enum(["high", "critical"]).default("critical"),
}).strict();

// Module 16 (library). The event carries only the reservation id; who to tell is looked up in the reservation itself (the student's guardians and
// the student, or the staff member). Module 16 is not changed.
const libraryReservation = z.object({ reservation_id: z.string().uuid(), book_id: z.string().uuid().optional() }).passthrough();

/** Priority events whose recipients and wording are decided in the database (platform_m18_event_notice_v1). In-app only. */
export const NOTICE_EVENTS = ["admission.application.submitted", "examination.schedule.published", "examination.schedule.changed", "examination.results.handoff_completed", "transport.seat.allocated"] as const;

export function buildCommsEventHandlers(db: Rpc): Record<string, EventHandler> {
  const notice: EventHandler = async (ev) => { await call(db, "platform_m18_event_notice_v1", { p_tenant_id: ev.tenant_id, p_event_id: ev.id }); };
  return {
    ...Object.fromEntries(NOTICE_EVENTS.map((type) => [type, notice])),
    // Any module can ask for a notification without importing a channel: emit this event with the recipients and the template.
    "comms.notify.requested": async (ev: DomainEventRow) => {
      const p = notifyRequested.parse(ev.payload);
      for (const r of p.recipients) for (const ch of p.channels) {
        await call(db, "comms_outbox_enqueue_v1", { p_tenant_id: ev.tenant_id, p_channel: ch, p_category: p.category, p_recipient_kind: r.kind, p_recipient_id: r.id, p_contact_point_id: null,
          p_template_key: p.template_key, p_locale: p.locale, p_payload: p.variables, p_dedupe_key: `event:${ev.id}:${ch}:${r.kind}:${r.id}`, p_source_type: p.source, p_source_event_id: ev.id, p_emergency_id: null });
      }
    },
    // Module 15 (transport) raising an incident creates an emergency broadcast that WAITS for a principal's approval. It never sends by itself.
    "transport.emergency.raised": async (ev: DomainEventRow) => {
      const p = transportEmergency.parse(ev.payload);
      await call(db, "comms_emergency_create_system_v1", { p_tenant_id: ev.tenant_id, p_title: p.title, p_body: p.body, p_severity: p.severity, p_audience_type: "transport_route",
        p_filter: { route_id: p.route_id }, p_channels: ["in_app", "push", "whatsapp", "sms"], p_source_type: "transport_incident", p_source_ref: p.incident_id });
    },
    "library.reservation.ready": (ev: DomainEventRow) => libraryNotice(db, ev, "library.reservation_ready"),
    "library.reservation.expired": (ev: DomainEventRow) => libraryNotice(db, ev, "library.reservation_expired"),
  };
}

async function libraryNotice(db: Rpc, ev: DomainEventRow, templateKey: string): Promise<void> {
  const p = libraryReservation.parse(ev.payload);
  const a = await call<{ found: boolean; book_title?: string; recipients: Array<{ kind: "user" | "guardian"; id: string }> }>(db, "comms_library_reservation_audience_v1", { p_tenant_id: ev.tenant_id, p_reservation_id: p.reservation_id });
  if (!a.found) return; // the reservation no longer exists: nothing to tell anyone
  for (const r of a.recipients) for (const ch of ["in_app", "email"] as const) {
    await call(db, "comms_outbox_enqueue_v1", { p_tenant_id: ev.tenant_id, p_channel: ch, p_category: "service", p_recipient_kind: r.kind, p_recipient_id: r.id, p_contact_point_id: null, p_template_key: templateKey, p_locale: "en",
      p_payload: { book_title: a.book_title ?? "Your book" }, p_dedupe_key: `event:${ev.id}:${ch}:${r.kind}:${r.id}`, p_source_type: "library", p_source_event_id: ev.id, p_emergency_id: null });
  }
}
