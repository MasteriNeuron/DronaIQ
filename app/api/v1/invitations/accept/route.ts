import { getAuthenticatedUser } from "@/lib/auth/session";
import { createRateLimiter, getClientIp } from "@/lib/security/rateLimiter";
import { createAdminClient } from "@/lib/supabase/admin";
import { createStaffService } from "@/lib/modules/staff/service";
import { ApiError, errorResponse, isSameOriginWrite, json, readJson } from "@/lib/api/errors";

const limiter = createRateLimiter({ limit: 10, windowMs: 60_000 });

/** Any signed-in user may present a token; there is no membership yet, so this is the one v1 route without a tenant permission. */
export async function POST(req: Request): Promise<Response> {
  try {
    if (!isSameOriginWrite(req.headers)) throw new ApiError(403, "forbidden");
    const user = await getAuthenticatedUser();
    if (!user) throw new ApiError(401, "unauthenticated");
    if (!limiter.check(`${user.id}|${getClientIp(req.headers)}`).allowed) throw new ApiError(429, "rate_limited");
    return json(await createStaffService(createAdminClient()).acceptInvitation(user.id, await readJson(req)));
  } catch (e) {
    return errorResponse(e);
  }
}
