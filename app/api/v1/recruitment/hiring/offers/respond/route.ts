import { createAdminClient } from "@/lib/supabase/admin";
import { ApiError, errorResponse, json, readJson } from "@/lib/api/errors";
import { createHiringService, type HiringDb } from "@/lib/modules/recruitment/hiring";
import { getClientIp, MemoryRateLimitStore } from "@/lib/security/rateLimiter";

/**
 * Candidate-facing offer response. No session: the one-time token from the offer message is the only credential (256-bit, stored hashed, expiring, single use).
 * A per-IP limiter slows guessing; it is in-memory (per instance), so a shared store is needed for multi-instance hard limits (documented limitation).
 */
const limiter = new MemoryRateLimitStore();
export async function POST(req: Request) {
  try {
    const ip = getClientIp(req.headers);
    const hit = limiter.hit(`rec-offer:${ip}`, 10 * 60_000, Date.now());
    if (hit.count > 20) throw new ApiError(429, "rate_limited");
    return json(await createHiringService(createAdminClient() as unknown as HiringDb).respondByToken(await readJson(req)));
  } catch (e) {
    return errorResponse(e);
  }
}
