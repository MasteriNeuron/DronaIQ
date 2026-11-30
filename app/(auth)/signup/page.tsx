import type { Metadata } from "next";
import Link from "next/link";
import { AuthShell } from "@/components/auth/AuthShell";
import { SignupPanel } from "@/components/auth/AuthForms";
import { canonicalUrl } from "@/lib/seo/platform";

export const metadata: Metadata = {
  title: "Start your free trial",
  alternates: { canonical: canonicalUrl("/signup") },
  robots: { index: false, follow: false },
};

export default function SignupPage() {
  return (
    <AuthShell wide title="Start your 14-day free trial" subtitle="Create your account, then set up your school in three short steps." footer={<>Already have an account? <Link href="/login" className="font-medium text-dq-navy underline underline-offset-2">Sign in</Link></>}>
      <SignupPanel />
    </AuthShell>
  );
}
