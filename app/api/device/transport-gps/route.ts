import { createAdminClient } from "@/lib/supabase/admin";
import { ApiError, errorResponse } from "@/lib/api/errors";
import { createRateLimiter, rateLimitHeaders, getClientIp } from "@/lib/security/rateLimiter";
import { authenticateGpsDevice, ingestDevicePing, MAX_DEVICE_BODY_BYTES } from "@/lib/modules/transport-fleet/gps-device";

/**
 * Machine endpoint for vehicle GPS devices (NOT a browser/session API, so it lives outside /api/v1).
 * Requirements per request: signed body (x-dronaiq-signature + x-dronaiq-timestamp, +/-5 minutes), the vehicle id in
 * x-dronaiq-device, credential derived from the server master secret and the vehicle's current key version.
 * Trip and vehicle are resolved by the database, never from the body. Cookies and CORS are irrelevant: no ambient authority.
 */
const perIp = createRateLimiter({ limit: 240, windowMs: 60_000 });
const perDevice = createRateLimiter({ limit: 40, windowMs: 60_000 });

export async function POST(req: Request) {
  try {
    const ip = perIp.check(`ip:${getClientIp(req.headers)}`);
    if (!ip.allowed) return Response.json({ error: "rate_limited" }, { status: 429, headers: { ...rateLimitHeaders(ip), "Cache-Control": "no-store" } });

    const declared = Number(req.headers.get("content-length") ?? "0");
    if (declared > MAX_DEVICE_BODY_BYTES) throw new ApiError(413, "too_large");
    const raw = await req.text();
    if (raw.length > MAX_DEVICE_BODY_BYTES) throw new ApiError(413, "too_large");

    const db = createAdminClient();
    const device = await authenticateGpsDevice(db, req, raw);
    const dev = perDevice.check(`dev:${device.vehicleId}`);
    if (!dev.allowed) return Response.json({ error: "rate_limited" }, { status: 429, headers: { ...rateLimitHeaders(dev), "Cache-Control": "no-store" } });

    let body: unknown;
    try { body = JSON.parse(raw); } catch { throw new ApiError(422, "invalid_value", "invalid json"); }
    const result = await ingestDevicePing(db, device, body);
    return Response.json(result, { status: result.accepted === false ? 200 : 201, headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    return errorResponse(e);
  }
}
