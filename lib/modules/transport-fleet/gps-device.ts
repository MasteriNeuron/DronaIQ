import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { ApiError } from "@/lib/api/errors";
import { authenticateRequest, deriveCredential, MIN_MASTER_LENGTH } from "@/lib/security/integrationKeys";
import { validateGpsPing } from "./gps-adapter";
import { devicePingSchema } from "./schemas";

/**
 * Device (machine) ingestion for GPS pings. The vehicle identity is NEVER taken from the body: it comes from the signed
 * `x-dronaiq-device` header, and the signature is checked against a credential derived from the server master secret,
 * (tenant, vehicle, key version). The tenant, enabled flag and key version are read from the vehicle's own row, so a leaked
 * credential is revoked by rotating/disabling it (key version bump) and one vehicle's credential can never write another's.
 */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
export const MAX_DEVICE_BODY_BYTES = 2048;

export function gpsCredentialFor(tenantId: string, vehicleId: string, keyVersion: number): string {
  return deriveCredential(process.env.INTEGRATION_KEY_SECRET, "gps", tenantId, vehicleId.toLowerCase(), keyVersion);
}

/** One uniform 401 for every authentication failure (unknown vehicle, disabled device, bad signature, stale timestamp). */
const unauthorized = () => new ApiError(401, "unauthenticated");

export async function authenticateGpsDevice(db: SupabaseClient, req: Request, rawBody: string): Promise<{ tenantId: string; vehicleId: string }> {
  const master = process.env.INTEGRATION_KEY_SECRET;
  if (!master || master.length < MIN_MASTER_LENGTH) throw new ApiError(503, "unavailable");
  const vehicleId = (req.headers.get("x-dronaiq-device") ?? "").trim().toLowerCase();
  // Signed requests only: a bare bearer token could be replayed indefinitely if it leaked from a log.
  if (!UUID.test(vehicleId) || !req.headers.get("x-dronaiq-signature") || !req.headers.get("x-dronaiq-timestamp")) throw unauthorized();
  const { data, error } = await db.from("transport_vehicle_specs").select("tenant_id, gps_enabled, gps_key_version").eq("vehicle_id", vehicleId).maybeSingle();
  if (error) throw new ApiError(500, "server_error");
  if (!data || data.gps_enabled !== true) throw unauthorized();
  const tenantId = String(data.tenant_id);
  const ok = authenticateRequest({
    master, scope: "gps", tenantId, entityId: vehicleId, keyVersion: Number(data.gps_key_version),
    headers: req.headers, url: new URL(req.url), rawBody, nowMs: Date.now(),
  });
  if (!ok) throw unauthorized();
  return { tenantId, vehicleId };
}

export async function ingestDevicePing(db: SupabaseClient, device: { tenantId: string; vehicleId: string }, body: unknown) {
  const parsed = devicePingSchema.parse(body);
  const check = validateGpsPing({ latitude: parsed.latitude, longitude: parsed.longitude, speed_kmph: parsed.speed_kmph ?? null });
  if (!check.valid) throw new ApiError(422, "invalid_value", "invalid ping");
  const { data, error } = await db.rpc("transport_ingest_gps_ping", {
    p_tenant_id: device.tenantId,
    p_vehicle_id: device.vehicleId,
    p_latitude: parsed.latitude,
    p_longitude: parsed.longitude,
    p_speed_kmph: parsed.speed_kmph ?? null,
    p_heading_deg: parsed.heading_deg ?? null,
    p_recorded_at: parsed.recorded_at,
    p_provider_ref: parsed.provider_ref,
    p_retention_hours: 24,
    p_max_per_minute: 30,
  });
  if (error) throw mapDeviceErr(error);
  const r = data as { accepted: boolean; duplicate: boolean; trip_id: string };
  return { accepted: r.accepted, duplicate: r.duplicate, trip_id: r.trip_id, overspeed: check.overspeed };
}

export function mapDeviceErr(error: { code?: string; hint?: string | null }): ApiError {
  switch (error.code) {
    case "P0403": return new ApiError(403, "forbidden");
    case "P0409": return new ApiError(409, "conflict", error.hint === "no_active_trip" ? "no active trip" : error.hint === "out_of_order" ? "out of order" : "conflict");
    case "P0422": return new ApiError(422, "invalid_value", "timestamp outside accepted window");
    case "P0429": return new ApiError(429, "rate_limited");
    default: return new ApiError(500, "server_error");
  }
}
