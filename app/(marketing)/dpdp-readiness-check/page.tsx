import type { Metadata } from "next";
import { ReadinessChecker } from "@/components/marketing/ReadinessChecker";

export const metadata: Metadata = {
  title: "DPDP May 2027 & CBSE Disclosure Readiness Check",
  description: "A free 2-minute checklist for Indian schools: are you ready for DPDP (May 2027) and CBSE Mandatory Public Disclosure? Hindi and English.",
  alternates: { canonical: "/dpdp-readiness-check" },
};

export default function Page() {
  return (
    <main className="mx-auto max-w-6xl px-4 py-12">
      <h1 className="font-display drona-navy text-center text-3xl font-semibold md:text-4xl">Are you ready for DPDP (May 2027) and CBSE disclosure?</h1>
      <p className="text-muted mx-auto mt-2 mb-8 max-w-prose text-center">13 questions, about 2 minutes. Get a score and your top gaps, in English or हिन्दी.</p>
      <ReadinessChecker />
    </main>
  );
}
