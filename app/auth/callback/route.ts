import { NextResponse, type NextRequest } from "next/server";
import type { EmailOtpType } from "@supabase/supabase-js";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { createRateLimiter, getClientIp, rateLimitHeaders } from "@/lib/security/rateLimiter";
import { landingFor } from "@/lib/auth/landing";
import { redirectToPath } from "@/lib/http/redirect";

const limiter = createRateLimiter({ limit: 20, windowMs: 60_000 });
const OTP_TYPES = new Set<EmailOtpType>(["signup", "invite", "magiclink", "recovery", "email_change", "email"]);

/**
 * Every link that signs a user in comes back here:
 *  - email links (confirm sign-up, reset password, invite, change email) carry ?token_hash=&type= and are verified
 *    server-side, so they work on any device or browser;
 *  - Google sign-in and older PKCE links carry ?code= and are exchanged for a session.
 * A password-recovery link always continues to /reset-password; everything else lands where the role decides.
 */
export async function GET(request: NextRequest) {
  const rl = limiter.check(`auth-callback:${getClientIp(request.headers)}`);
  if (!rl.allowed) return new NextResponse("Too Many Requests", { status: 429, headers: rateLimitHeaders(rl) });

  const sp = request.nextUrl.searchParams;
  const fail = (reason = "auth") => redirectToPath(`/login?error=${reason}`);
  if (sp.get("error")) return fail(sp.get("error") === "access_denied" ? "cancelled" : "auth");

  const next = sp.get("next");
  const tokenHash = sp.get("token_hash");
  const type = sp.get("type") as EmailOtpType | null;
  const code = sp.get("code");
  const supabase = await createSupabaseServerClient();

  let recovery = false;
  if (tokenHash && type && OTP_TYPES.has(type)) {
    const { error } = await supabase.auth.verifyOtp({ type, token_hash: tokenHash });
    if (error) return fail();
    recovery = type === "recovery";
  } else if (code) {
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (error) return fail();
  } else {
    return fail();
  }

  // A school's own reset page (/s/<slug>/reset-password) keeps the reset inside that school's look.
  const schoolReset = typeof next === "string" && /^\/s\/[a-z0-9][a-z0-9-]{1,61}[a-z0-9]\/reset-password$/.test(next) ? next : null;
  if (recovery || next === "/reset-password" || schoolReset) return redirectToPath(schoolReset ?? "/reset-password");
  const { data } = await supabase.auth.getUser();
  if (!data.user) return fail();
  return redirectToPath(await landingFor(data.user.id, next));
}
