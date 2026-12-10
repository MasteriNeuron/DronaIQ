import { NextResponse, type NextRequest } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getAuthenticatedUser } from "@/lib/auth/session";
import { takenDesigns } from "@/lib/onboarding/designs";
import { createRateLimiter, getClientIp, rateLimitHeaders } from "@/lib/security/rateLimiter";

const limiter = createRateLimiter({ limit: 30, windowMs: 60_000 });

/** For the look picker: which layout + palette pairs schools in this district already use. Signed-in users only; keys only. */
export async function GET(request: NextRequest) {
  const rl = limiter.check(`designs:${getClientIp(request.headers)}`);
  if (!rl.allowed) return new NextResponse("Too Many Requests", { status: 429, headers: rateLimitHeaders(rl) });
  if (!(await getAuthenticatedUser())) return new NextResponse("Unauthorized", { status: 401 });
  const q = request.nextUrl.searchParams;
  const taken = await takenDesigns(createAdminClient(), { district: q.get("district"), state: q.get("state") });
  return NextResponse.json({ taken }, { headers: { "Cache-Control": "no-store" } });
}
