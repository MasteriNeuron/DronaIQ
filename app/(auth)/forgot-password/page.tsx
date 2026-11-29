import type { Metadata } from "next";
import Link from "next/link";
import { AuthShell } from "@/components/auth/AuthShell";
import { ForgotForm } from "@/components/auth/AuthForms";

export const metadata: Metadata = { title: "Forgot password", robots: { index: false, follow: false } };

export default function ForgotPage() {
  return (
    <AuthShell title="Reset your password" subtitle="We will email you a secure link." footer={<Link href="/login" className="font-medium text-dq-navy underline underline-offset-2">Back to sign in</Link>}>
      <ForgotForm />
    </AuthShell>
  );
}
