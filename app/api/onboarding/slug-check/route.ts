import { NextResponse, type NextRequest } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getAuthenticatedUser } from "@/lib/auth/session";
import { checkSlug } from "@/lib/onboarding/slugs";
import { createRateLimiter, getClientIp, rateLimitHeaders } from "@/lib/security/rateLimiter";

const limiter = createRateLimiter({ limit: 40, windowMs: 60_000 });

/** Live subdomain check for the wizard. Signed-in users only, so it cannot be used to enumerate tenants anonymously. */
export async function GET(request: NextRequest) {
  const rl = limiter.check(`slug:${getClientIp(request.headers)}`);
  if (!rl.allowed) return new NextResponse("Too Many Requests", { status: 429, headers: rateLimitHeaders(rl) });
  if (!(await getAuthenticatedUser())) return new NextResponse("Unauthorized", { status: 401 });
  const c = checkSlug(request.nextUrl.searchParams.get("slug") ?? "");
  if (!c.ok) return NextResponse.json({ available: false, reason: c.reason }, { headers: { "Cache-Control": "no-store" } });
  const { data } = await createAdminClient().from("tenants").select("id").eq("slug", c.slug).maybeSingle();
  return NextResponse.json({ available: !data, reason: data ? "taken" : null }, { headers: { "Cache-Control": "no-store" } });
}
