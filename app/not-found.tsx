import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft, HelpCircle, Home, IndianRupee } from "lucide-react";
import { AuthShell } from "@/components/auth/AuthShell";
import { OpenEklavyaButton } from "@/components/eklavya/OpenEklavyaButton";

export const metadata: Metadata = { title: "Page not found", robots: { index: false, follow: true } };

/** Branded 404 in DronaIQ's ivory and navy, with the most useful ways forward. */
export default function NotFound() {
  const link = "dq-neu-raised flex items-center gap-3 rounded-2xl px-4 py-3 text-[15px] font-semibold text-dq-navy transition-transform hover:-translate-y-px";
  return (
    <AuthShell title="Page not found" subtitle="The page you're looking for has moved or doesn't exist. These will help you find your way.">
      <div className="space-y-3">
        <Link href="/" className={link}><Home className="h-5 w-5 text-dq-saffron" />DronaIQ home</Link>
        <Link href="/faq" className={link}><HelpCircle className="h-5 w-5 text-dq-saffron" />Frequently asked questions</Link>
        <Link href="/pricing" className={link}><IndianRupee className="h-5 w-5 text-dq-saffron" />Plans and pricing</Link>
        <OpenEklavyaButton className={`${link} w-full`}><ArrowLeft className="h-5 w-5 rotate-180 text-dq-saffron" />Ask Eklavya, our assistant</OpenEklavyaButton>
      </div>
    </AuthShell>
  );
}
