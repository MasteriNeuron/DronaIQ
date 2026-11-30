import type { Metadata } from "next";
import Link from "next/link";
import { AuthShell } from "@/components/auth/AuthShell";
import { ResetForm } from "@/components/auth/AuthForms";
import { getAuthenticatedUser } from "@/lib/auth/session";
import { canonicalUrl } from "@/lib/seo/platform";

export const metadata: Metadata = {
  title: "Choose a new password",
  alternates: { canonical: canonicalUrl("/reset-password") },
  robots: { index: false, follow: false },
};

export default async function ResetPage() {
  const user = await getAuthenticatedUser();
  return (
    <AuthShell title="Choose a new password" footer={<Link href="/login" className="font-medium text-dq-navy underline underline-offset-2">Back to sign in</Link>}>
      {user ? <ResetForm /> : <p role="alert" className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900">This reset link has expired. <Link href="/forgot-password" className="underline">Request a new one</Link>.</p>}
    </AuthShell>
  );
}
