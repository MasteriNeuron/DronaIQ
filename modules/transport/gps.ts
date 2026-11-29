import { z } from "zod";
import { call, rows, RpcError, SQLSTATE, type Rpc } from "@/lib/db/rpc";

/** The school's 40 km/h speed-governor rule: any ping above this means the governor is missing, failed or bypassed. */
export const GOVERNOR_LIMIT_KMPH = 40;

const Event = z.object({
  ts: z.string().datetime({ offset: true }),
  speed_kmph: z.number().min(0).max(300),
  cctv_ok: z.boolean().optional(),
}); // zod strips unknown keys: latitude/longitude/driver/student data from an OEM payload are discarded at the edge

export const GpsBatch = z.object({
  batch_id: z.string().regex(/^[A-Za-z0-9._:-]{8,80}$/),
  vehicle: z.string().min(6).max(16),
  events: z.array(Event).min(1).max(5000),
});
export type GpsBatchInput = z.infer<typeof GpsBatch>;

export interface DayAggregate {
  day: string; gps: number; cctv: number; cctvOk: number; overspeed: number; maxSpeed: number; first: string; last: string;
}

const istDay = (ms: number) => new Date(ms + 5.5 * 3600_000).toISOString().slice(0, 10);

/** Pure: batch -> per-IST-day aggregates. */
export function aggregateBatch(b: GpsBatchInput): DayAggregate[] {
  const by = new Map<string, DayAggregate>();
  for (const e of b.events) {
    const ms = Date.parse(e.ts);
    const day = istDay(ms);
    const a = by.get(day) ?? { day, gps: 0, cctv: 0, cctvOk: 0, overspeed: 0, maxSpeed: 0, first: e.ts, last: e.ts };
    a.gps++;
    if (e.cctv_ok !== undefined) { a.cctv++; if (e.cctv_ok) a.cctvOk++; }
    if (e.speed_kmph > GOVERNOR_LIMIT_KMPH) a.overspeed++;
    a.maxSpeed = Math.max(a.maxSpeed, e.speed_kmph);
    if (Date.parse(e.ts) < Date.parse(a.first)) a.first = e.ts;
    if (Date.parse(e.ts) > Date.parse(a.last)) a.last = e.ts;
    by.set(day, a);
  }
  return [...by.values()].sort((x, y) => x.day.localeCompare(y.day));
}

export type IngestOutcome = "applied" | "duplicate" | "unknown_vehicle";

/** Idempotent per (partner, batch_id); a failed attempt is retried by the partner and re-applied, never lost or doubled. */
export async function ingestGpsBatch(db: Rpc, tenantId: string, partnerId: string, batch: GpsBatchInput): Promise<IngestOutcome> {
  const rec = rows<{ event_id: string; should_process: boolean }>(await call(db, "webhook_claim", {
    p_tenant_id: tenantId, p_provider: `gps:${partnerId}`, p_external_id: `batch:${batch.batch_id}`,
    p_payload: { vehicle: batch.vehicle.slice(0, 16), events: batch.events.length },
  }))[0]!;
  if (!rec.should_process) return "duplicate";
  try {
    let known = true;
    for (const a of aggregateBatch(batch)) {
      const ok = await call<boolean>(db, "transport_ingest_telemetry", {
        p_tenant_id: tenantId, p_partner_id: partnerId, p_vehicle_reg: batch.vehicle, p_day: a.day,
        p_gps_pings: a.gps, p_cctv_pings: a.cctv, p_cctv_ok: a.cctvOk, p_overspeed: a.overspeed, p_max_speed: a.maxSpeed, p_first: a.first, p_last: a.last,
      });
      if (!ok) { known = false; break; }
    }
    await call(db, "webhook_mark", { p_tenant_id: tenantId, p_event_id: rec.event_id, p_status: known ? "processed" : "ignored" });
    return known ? "applied" : "unknown_vehicle";
  } catch (e) {
    await call(db, "webhook_mark", { p_tenant_id: tenantId, p_event_id: rec.event_id, p_status: "failed", p_error: e instanceof RpcError ? e.code ?? "rpc" : "error" }).catch(() => undefined);
    throw e;
  }
}
export { SQLSTATE };
