import type { Metadata } from "next";
import Link from "next/link";
import { AuthShell } from "@/components/auth/AuthShell";
import { LoginPanel } from "@/components/auth/AuthForms";
import { schoolNext } from "@/lib/auth/routing";
import { canonicalUrl } from "@/lib/seo/platform";

export const metadata: Metadata = {
  title: "Sign in",
  alternates: { canonical: canonicalUrl("/login") },
  robots: { index: false, follow: false },
};
const MESSAGES: Record<string, string> = { no_access: "This account has no school workspace yet. Create one to continue.", auth: "That link has expired or was already used. Please sign in, or request a new link.", google: "Google sign-in could not start. Please try again, or sign in with your email.", cancelled: "Google sign-in was cancelled." };

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string; error?: string }> }) {
  const sp = await searchParams;
  const next = schoolNext(sp.next) ?? undefined;
  const msg = sp.error ? MESSAGES[sp.error] : null;
  return (
    <AuthShell title="Welcome back" subtitle="Sign in to your school workspace." footer={<>New to DronaIQ? <Link href="/signup" className="font-medium text-dq-navy underline underline-offset-2">Start your free trial</Link></>}>
      {msg ? <p role="alert" className="mb-4 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900">{msg}</p> : null}
      <LoginPanel next={next} />
    </AuthShell>
  );
}
