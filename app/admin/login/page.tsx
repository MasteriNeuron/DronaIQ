import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { LoginForms } from "@/components/admin/LoginForms";
import { peekAdmin } from "@/lib/admin/server";
import { isSafeInternalPath } from "@/lib/security/safePath";

export const metadata: Metadata = { title: "Sign in · School admin", robots: { index: false, follow: false } };
const MESSAGES: Record<string, string> = { no_access: "This account does not have access to a school admin. Ask your principal to invite you.", auth: "That sign-in link has expired. Please try again." };

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string; error?: string }> }) {
  const sp = await searchParams;
  const next = typeof sp.next === "string" && isSafeInternalPath(sp.next) && sp.next.startsWith("/admin/") && !sp.next.startsWith("/admin/login") ? sp.next : "/admin";
  // Already signed in with a valid school role: skip the form. (`no_access` means signed in but not an admin: show the message.)
  if (!sp.error && (await peekAdmin())) redirect(next);
  const msg = sp.error ? MESSAGES[sp.error] : null;
  return (
    <main className="flex min-h-dvh items-center justify-center bg-adm-canvas px-4 py-10">
      <div className="w-full max-w-sm">
        <div className="mb-6 text-center">
          <div className="inline-flex items-center gap-2 rounded-full bg-adm-navy px-4 py-1.5 text-sm font-semibold text-white"><span className="text-adm-gold">Drona</span>IQ</div>
          <h1 className="mt-4 text-2xl font-semibold text-adm-navy">School admin sign-in</h1>
          <p className="mt-1 text-sm text-adm-mute">Principals, trustees, admin staff and teachers</p>
        </div>
        <div className="rounded-2xl border border-adm-line bg-white p-6 shadow-sm">
          {msg ? <p role="alert" className="mb-4 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900">{msg}</p> : null}
          <LoginForms next={next} />
        </div>
      </div>
    </main>
  );
}
