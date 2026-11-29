import { createAdminClient } from "@/lib/supabase/admin";
import { tenantRoute } from "@/lib/api/v1";
import { ApiError, errorResponse } from "@/lib/api/errors";
import { createRateLimiter, getClientIp } from "@/lib/security/rateLimiter";
import { createCalendarService } from "@/lib/modules/calendar/service";

const limiter = createRateLimiter({ limit: 30, windowMs: 60_000 });
const HEADERS = { "Content-Type": "text/calendar; charset=utf-8", "Content-Disposition": 'attachment; filename="school-calendar.ics"', "Cache-Control": "no-store" };

/** Signed-in members get the feed for their role; a feed token (hashed at rest) gets the public 'all audience' feed only. */
const member = tenantRoute("calendar:read", "core.calendar", async ({ req, ctx }) => {
  const academicYear = new URL(req.url).searchParams.get("academic_year") ?? undefined;
  const ics = await createCalendarService(createAdminClient()).exportIcs(ctx.tenantId, academicYear, ctx.role);
  return new Response(ics, { status: 200, headers: HEADERS });
});

export async function GET(req: Request): Promise<Response> {
  const url = new URL(req.url);
  const token = url.searchParams.get("token");
  if (!token) return member(req);
  try {
    if (!limiter.check(getClientIp(req.headers)).allowed) throw new ApiError(429, "rate_limited");
    if (token.length < 20 || token.length > 200) throw new ApiError(401, "invalid_token");
    const ics = await createCalendarService(createAdminClient()).exportIcsByToken(token, url.searchParams.get("academic_year") ?? undefined);
    return new Response(ics, { status: 200, headers: HEADERS });
  } catch (e) {
    return errorResponse(e);
  }
}
