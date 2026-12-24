/** Pure deterministic transport & fleet calculations (zero DB / I/O). */

export type ComplianceState = "compliant" | "expiring_soon" | "expired";

export interface RouteTimeWindow {
  route_id: string;
  vehicle_id: string | null;
  driver_id: string;
  morning_start_time: string | null;
  afternoon_start_time: string | null;
}

/** Computes km-per-unit mileage and cost-per-km in integer paise. */
export function computeFuelEfficiency(params: {
  deltaKm: number | null;
  quantityUnits: number;
  totalCostPaise: number;
}): { mileage_km_per_unit: number | null; cost_per_km_paise: number | null } {
  if (params.deltaKm === null || params.deltaKm <= 0 || params.quantityUnits <= 0) {
    return { mileage_km_per_unit: null, cost_per_km_paise: null };
  }
  return {
    mileage_km_per_unit: Math.round((params.deltaKm / params.quantityUnits) * 100) / 100,
    cost_per_km_paise: Math.round(params.totalCostPaise / params.deltaKm),
  };
}

/** Evaluates compliance document expiry relative to a reference ISO date. */
export function evaluateComplianceStatus(expiresOn: string, todayIso: string, warnDays = 30): ComplianceState {
  const expMs = Date.parse(`${expiresOn}T00:00:00Z`);
  const todayMs = Date.parse(`${todayIso}T00:00:00Z`);
  const diffDays = Math.floor((expMs - todayMs) / 86_400_000);
  if (diffDays < 0) return "expired";
  if (diffDays <= warnDays) return "expiring_soon";
  return "compliant";
}

/** Detects overlapping vehicle or driver assignments across active routes starting at the same time. */
export function detectRouteConflicts(routes: readonly RouteTimeWindow[]): Array<{
  type: "vehicle" | "driver";
  resource_id: string;
  slot: "morning" | "afternoon";
  route_ids: [string, string];
}> {
  const conflicts: Array<{
    type: "vehicle" | "driver";
    resource_id: string;
    slot: "morning" | "afternoon";
    route_ids: [string, string];
  }> = [];

  for (let i = 0; i < routes.length; i++) {
    for (let j = i + 1; j < routes.length; j++) {
      const a = routes[i]!;
      const b = routes[j]!;
      for (const slot of ["morning", "afternoon"] as const) {
        const ta = slot === "morning" ? a.morning_start_time : a.afternoon_start_time;
        const tb = slot === "morning" ? b.morning_start_time : b.afternoon_start_time;
        if (!ta || !tb || ta !== tb) continue;
        if (a.driver_id === b.driver_id) {
          conflicts.push({ type: "driver", resource_id: a.driver_id, slot, route_ids: [a.route_id, b.route_id] });
        }
        if (a.vehicle_id && b.vehicle_id && a.vehicle_id === b.vehicle_id) {
          conflicts.push({ type: "vehicle", resource_id: a.vehicle_id, slot, route_ids: [a.route_id, b.route_id] });
        }
      }
    }
  }
  return conflicts;
}

/** Computes fleet utilization percentage safely (null when capacity unknown or zero). */
export function computeUtilizationPct(assigned: number, seats: number | null): number | null {
  if (!seats || seats <= 0) return null;
  return Math.round((Math.max(0, assigned) / seats) * 10_000) / 100;
}
