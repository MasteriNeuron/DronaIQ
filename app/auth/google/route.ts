import { NextResponse, type NextRequest } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { createRateLimiter, getClientIp, rateLimitHeaders } from "@/lib/security/rateLimiter";
import { schoolNext } from "@/lib/auth/routing";
import { authOrigin } from "@/lib/auth/landing";
import { redirectToPath } from "@/lib/http/redirect";

const limiter = createRateLimiter({ limit: 20, windowMs: 10 * 60_000 });

/**
 * "Continue with Google": starts Supabase's Google OAuth (PKCE). The code verifier is stored in a cookie on this
 * response, and Google returns to /auth/callback, which exchanges the code and routes the user (HQ, school or onboarding).
 * A plain link (GET) so it works without JavaScript and is never blocked by the form-action CSP.
 */
export async function GET(request: NextRequest) {
  const rl = limiter.check(`auth-google:${getClientIp(request.headers)}`);
  if (!rl.allowed) return new NextResponse("Too Many Requests", { status: 429, headers: rateLimitHeaders(rl) });

  const callback = new URL("/auth/callback", authOrigin(request.headers));
  const next = schoolNext(request.nextUrl.searchParams.get("next"));
  if (next) callback.searchParams.set("next", next);

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.auth.signInWithOAuth({
    provider: "google",
    options: { redirectTo: callback.toString(), skipBrowserRedirect: true, queryParams: { prompt: "select_account" } },
  });
  if (error || !data?.url) return redirectToPath("/login?error=google");
  return NextResponse.redirect(data.url, 303);
}
