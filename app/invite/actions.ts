"use server";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { getAuthenticatedUser } from "@/lib/auth/session";
import { createStaffService } from "@/lib/modules/staff/service";
import { createAdminClient } from "@/lib/supabase/admin";
import { createRateLimiter, getClientIp } from "@/lib/security/rateLimiter";
import { landingFor } from "@/lib/auth/landing";
import { INVITE_COOKIE, isInviteToken } from "@/lib/auth/invite";
import { RpcError } from "@/lib/db/rpc";

export interface AcceptState { ok?: boolean; message?: string }
const limiter = createRateLimiter({ limit: 10, windowMs: 10 * 60_000 });
const MESSAGES: Record<string, string> = {
  P0404: "This invitation was not found, or it is meant for a different person.",
  P0409: "This invitation was already used, or your account already has a different role at this school.",
  P0410: "This invitation was cancelled by the school.",
  P0411: "This invitation has expired. Ask the school to send a new one.",
};

/** Accepts the invitation for the signed-in user (the token is checked by its hash in the database), then lands them by role. */
export async function acceptInviteAction(_: AcceptState, f: FormData): Promise<AcceptState> {
  const token = f.get("token");
  if (!isInviteToken(token)) return { ok: false, message: "This invitation link is not valid." };
  const user = await getAuthenticatedUser();
  if (!user) redirect(`/login?next=${encodeURIComponent("/invite")}`);
  if (!limiter.check(`invite:${user.id}:${getClientIp(await headers())}`).allowed) return { ok: false, message: "Too many attempts. Please wait a few minutes." };
  try {
    await createStaffService(createAdminClient()).acceptInvitation(user.id, { token });
  } catch (e) {
    const code = e instanceof RpcError ? e.code ?? "" : "";
    // a used, cancelled, expired or unknown invitation will never work: stop sending this person back here
    if (code in MESSAGES) (await cookies()).delete(INVITE_COOKIE);
    return { ok: false, message: MESSAGES[code] ?? "We could not accept this invitation. Please try again." };
  }
  (await cookies()).delete(INVITE_COOKIE);
  redirect(await landingFor(user.id, null));
}
