import type { Metadata } from "next";
import Link from "next/link";
import { cookies, headers } from "next/headers";
import { AuthShell } from "@/components/auth/AuthShell";
import { AcceptInviteForm } from "@/components/auth/AcceptInviteForm";
import { getAuthenticatedUser } from "@/lib/auth/session";
import { INVITE_COOKIE, isInviteToken } from "@/lib/auth/invite";

export const metadata: Metadata = { title: "Accept your invitation", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

/**
 * Where an invitation link lands. The token is kept in an httpOnly cookie for 7 days (set by the proxy on the first
 * visit), so a new person can create an account, confirm their email or use Google and still come back here.
 */
export default async function InvitePage({ searchParams }: { searchParams: Promise<{ token?: string }> }) {
  const sp = await searchParams;
  const token = isInviteToken(sp.token) ? sp.token : (await cookies()).get(INVITE_COOKIE)?.value;
  await headers();
  if (!isInviteToken(token)) {
    return (
      <AuthShell title="Invitation link not valid" subtitle="The link may be incomplete. Open it again from the message your school sent, or ask them for a new one.">
        <p className="text-center text-sm"><Link className="font-medium text-dq-navy underline" href="/login">Go to sign in</Link></p>
      </AuthShell>
    );
  }
  const user = await getAuthenticatedUser();
  if (!user) {
    return (
      <AuthShell title="You're invited" subtitle="Your school has invited you to DronaIQ. Sign in, or create your free account with the email or mobile number the school has, to accept.">
        <div className="space-y-3">
          <a href={`/auth/google?next=${encodeURIComponent("/invite")}`} className="dq-neu-raised flex w-full items-center justify-center rounded-full px-6 py-3.5 text-[15px] font-semibold text-dq-navy">Continue with Google</a>
          <Link href={`/login?next=${encodeURIComponent("/invite")}`} className="dq-neu-btn flex w-full items-center justify-center rounded-full px-6 py-3.5 text-[15px] font-bold text-white">Sign in with email</Link>
          <Link href="/signup?invite=1" className="block text-center text-sm font-medium text-dq-navy underline underline-offset-4">New here? Create your account</Link>
        </div>
      </AuthShell>
    );
  }
  return (
    <AuthShell title="Accept your invitation" subtitle={`Signed in as ${user.email ?? "your account"}. Accept to join your school's workspace.`}
      footer={<>Not you? <Link href="/login" className="font-medium text-dq-navy underline underline-offset-2">Use another account</Link></>}>
      <AcceptInviteForm token={token} />
    </AuthShell>
  );
}
