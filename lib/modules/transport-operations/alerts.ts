/**
 * Bus arrival alerts without GPS hardware: the driver (or conductor) taps "reached stop N" on a phone page, and parents whose
 * child boards or alights at an upcoming stop get a message. With GPS later, the same function takes the stop from the vehicle feed.
 */
export interface RouteStop { id: string; sequence: number; name: string }

export interface StopAlert {
  stopId: string;
  stopName: string;
  /** 0 = the bus has reached this stop; 1 = it is one stop away. */
  stopsAway: number;
  kind: "arrived" | "approaching";
}

/** Stops to notify when the bus reaches `currentSequence`: that stop ("arrived") and the next `leadStops` ("approaching"). */
export function alertsForStop(stops: RouteStop[], currentSequence: number, leadStops = 1): StopAlert[] {
  const ordered = [...stops].sort((a, b) => a.sequence - b.sequence);
  const at = ordered.findIndex((s) => s.sequence === currentSequence);
  if (at < 0) return [];
  const out: StopAlert[] = [];
  for (let i = 0; i <= leadStops; i++) {
    const s = ordered[at + i];
    if (s) out.push({ stopId: s.id, stopName: s.name, stopsAway: i, kind: i === 0 ? "arrived" : "approaching" });
  }
  return out;
}

/** One alert per trip, stop and kind. Retries and a double tap by the driver cannot message parents twice. */
export function alertIdempotencyKey(tripId: string, stopId: string, kind: StopAlert["kind"], studentId: string): string {
  return `bus:${tripId}:${stopId}:${kind}:${studentId}`;
}

export function alertText(school: string, a: StopAlert, vehicle: string): string {
  return a.kind === "arrived"
    ? `${school}: bus ${vehicle} has reached ${a.stopName}.`
    : `${school}: bus ${vehicle} is about to reach ${a.stopName}.`;
}
