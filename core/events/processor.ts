import { call, rows, type Rpc } from "@/lib/db/rpc";

export interface DomainEventRow { id: string; tenant_id: string; event_type: string; payload: Record<string, unknown>; attempts: number }
export type EventHandler = (ev: DomainEventRow) => Promise<void>;

/**
 * Outbox consumer. Only event types that have a handler are claimed (so unhandled types never starve the queue), claiming
 * is `for update skip locked`, and a failure is retried up to 5 times before dead-lettering.
 */
export async function processEvents(db: Rpc, handlers: Record<string, EventHandler>, limit = 50) {
  const claimed = rows<DomainEventRow>(await call(db, "events_claim", { p_limit: limit, p_types: Object.keys(handlers) }));
  const out = { claimed: claimed.length, processed: 0, failed: 0 };
  for (const ev of claimed) {
    try {
      await handlers[ev.event_type]!(ev);
      await call(db, "events_mark", { p_event_id: ev.id, p_ok: true, p_error: null });
      out.processed++;
    } catch (e) {
      await call(db, "events_mark", { p_event_id: ev.id, p_ok: false, p_error: e instanceof Error ? e.message : "error" });
      out.failed++;
    }
  }
  return out;
}
