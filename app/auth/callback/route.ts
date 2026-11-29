import { NextResponse, type NextRequest } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { createRateLimiter, getClientIp, rateLimitHeaders } from "@/lib/security/rateLimiter";
import { safeRedirectTarget } from "@/lib/security/safePath";

const limiter = createRateLimiter({ limit: 20, windowMs: 60_000 });

export async function GET(request: NextRequest) {
  const rl = limiter.check(`auth-callback:${getClientIp(request.headers)}`);
  if (!rl.allowed) return new NextResponse("Too Many Requests", { status: 429, headers: rateLimitHeaders(rl) });

  const { searchParams } = new URL(request.url);
  const next = safeRedirectTarget(searchParams.get("next"), "/");
  const code = searchParams.get("code");
  if (code) {
    const supabase = await createSupabaseServerClient();
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (!error) return NextResponse.redirect(new URL(next, request.url));
  }
  return NextResponse.redirect(new URL(next.startsWith("/admin") ? "/admin/login?error=auth" : "/login?error=auth", request.url));
}
