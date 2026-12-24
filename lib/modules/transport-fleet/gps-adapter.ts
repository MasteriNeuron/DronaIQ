/**
 * Fail-safe Module 30 GPS / live-tracking provider adapter.
 * No external provider credentials or outbound HTTP calls are made in local/offline environments.
 * When live tracking is disabled, callers receive an explicit `provider_unconfigured` result
 * rather than fabricated vehicle coordinates.
 */

export interface GpsPingInput {
  /** Identity is derived server-side from the authenticated device; these are never trusted from a client. */
  vehicle_id?: string;
  trip_id?: string;
  latitude: number;
  longitude: number;
  speed_kmph?: number | null;
  heading_deg?: number | null;
}

export interface GpsProviderStatus {
  enabled: boolean;
  provider: string;
  mode: "disabled" | "live";
  reason?: string;
}

export function getGpsProviderStatus(env: Record<string, string | undefined> = process.env): GpsProviderStatus {
  const configured = env.TRANSPORT_GPS_PROVIDER_ENABLED === "true" && Boolean(env.TRANSPORT_GPS_PROVIDER_NAME);
  if (!configured) {
    return {
      enabled: false,
      provider: "none",
      mode: "disabled",
      reason: "Module 30 GPS provider is not configured; live external polling is disabled (fail-safe).",
    };
  }
  return {
    enabled: true,
    provider: env.TRANSPORT_GPS_PROVIDER_NAME!,
    mode: "live",
  };
}

/** Validates coordinate bounds and speed-governor ceiling (Indian school bus limit: 40 km/h by default). */
export function validateGpsPing(ping: GpsPingInput, speedLimitKmph = 40): {
  valid: boolean;
  overspeed: boolean;
  error?: string;
} {
  if (!Number.isFinite(ping.latitude) || ping.latitude < -90 || ping.latitude > 90) {
    return { valid: false, overspeed: false, error: "latitude out of bounds" };
  }
  if (!Number.isFinite(ping.longitude) || ping.longitude < -180 || ping.longitude > 180) {
    return { valid: false, overspeed: false, error: "longitude out of bounds" };
  }
  const speed = ping.speed_kmph ?? 0;
  if (!Number.isFinite(speed) || speed < 0 || speed > 200) {
    return { valid: false, overspeed: false, error: "speed out of bounds" };
  }
  return { valid: true, overspeed: speed > speedLimitKmph };
}
