import { ApiError, errorResponse, isSameOriginWrite } from "@/lib/api/errors";
import { requireHqPermissionApi } from "@/lib/hq/server";
import { createRateLimiter, getClientIp } from "@/lib/security/rateLimiter";
import { PUBLIC_UPLOAD_REFUSED } from "@/lib/modules/site-assets/legacy-upload";

const limiter = createRateLimiter({ limit: 120, windowMs: 60_000 });

/**
 * Retired. This route used to issue upload links into a school's PUBLIC folder for the DronaIQ team. A school's photos now enter through the
 * asset lifecycle: the school's staff upload privately and its principal approves (/api/v1/site/assets). The team can still arrange items in a
 * school's gallery from the school's approved assets. Answers 410 with a documented body so old clients fail clearly.
 */
export async function POST(request: Request): Promise<Response> {
  try {
    if (!limiter.check(`hq-media-up:${getClientIp(request.headers)}`).allowed) throw new ApiError(429, "rate_limited");
    if (!isSameOriginWrite(request.headers)) throw new ApiError(403, "forbidden");
    await requireHqPermissionApi("hq:site.edit");
    return Response.json({ ...PUBLIC_UPLOAD_REFUSED, message: "This route is retired. " + PUBLIC_UPLOAD_REFUSED.message }, { status: 410, headers: { "Cache-Control": "no-store" } });
  } catch (e) { return errorResponse(e); }
}
