import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, ChevronRight, MessageCircle } from "lucide-react";
import { FAQ_GROUPS, plainAnswer } from "@/lib/eklavya/faq";
import { parseBlocks } from "@/lib/eklavya/validate";
import { EKLAVYA_NAME } from "@/lib/eklavya/config";
import { buildMarketingMetadata } from "@/lib/seo/metadata";
import { buildBreadcrumbListSchema, buildFaqPageSchema } from "@/lib/seo/schema";
import { JsonLdScript } from "@/components/seo/JsonLdScript";
import { Hero } from "@/components/marketing/PageParts";
import { OpenEklavyaButton } from "@/components/eklavya/OpenEklavyaButton";

export const metadata: Metadata = buildMarketingMetadata({
  path: "/faq",
  title: "FAQ: DronaIQ School Operating System",
  description: "Answers about DronaIQ: what it does, pricing, the free trial, modules and portals, school websites, CBSE disclosure, DPDP, integrations, sign-in and support.",
});

/** Answer text with its [label](/path) links rendered as real links (the same safe parser the chat uses). */
function Answer({ text }: { text: string }) {
  return (
    <>
      {parseBlocks(text).map((b, i) => (
        <p key={i} className="mt-3 text-[15px] leading-relaxed text-dq-navy/75">
          {b.pieces.map((p, j) => p.t === "link" ? <Link key={j} href={p.href} className="font-medium text-dq-saffron-hover underline decoration-dq-saffron/40 underline-offset-2 hover:decoration-dq-saffron">{p.v}</Link> : p.t === "bold" ? <strong key={j}>{p.v}</strong> : <span key={j}>{p.v}</span>)}
        </p>
      ))}
    </>
  );
}

export default function FaqPage() {
  const all = FAQ_GROUPS.flatMap((g) => g.items).map((f) => ({ q: f.q, a: plainAnswer(f.a) }));
  return (
    <>
      <JsonLdScript data={[buildBreadcrumbListSchema([{ name: "Home", path: "/" }, { name: "FAQ", path: "/faq" }]), buildFaqPageSchema("/faq", all)]} />
      <Hero
        trail={[{ label: "Resources", href: "/resources/guides" }, { label: "FAQ" }]}
        title="Frequently asked questions"
        tagline="Clear answers on DronaIQ, plans, set-up, portals, websites, compliance and support. Can't find yours? Ask Eklavya, our support assistant."
        iconKey="HelpCircle"
        actions={<>
          <OpenEklavyaButton className="dq-btn-saffron dq-sheen inline-flex items-center gap-2 rounded-lg px-6 py-3"><MessageCircle className="h-4 w-4" />Ask {EKLAVYA_NAME}</OpenEklavyaButton>
          <Link href="/signup" className="dq-btn-ghost inline-flex items-center gap-2 rounded-lg px-6 py-3 font-semibold">Start free trial<ArrowRight className="h-4 w-4" /></Link>
        </>}
      />
      <section className="bg-dq-ivory">
        <div className="mx-auto grid max-w-[84rem] gap-10 px-5 py-14 md:py-20 lg:grid-cols-[16rem_1fr]">
          <nav aria-label="FAQ topics" className="lg:sticky lg:top-24 lg:self-start">
            <p className="dq-eyebrow text-dq-saffron-hover">Topics</p>
            <ul className="mt-4 flex flex-wrap gap-2 lg:flex-col lg:gap-1">
              {FAQ_GROUPS.map((g) => (
                <li key={g.id}><a href={`#${g.id}`} className="block rounded-lg px-3 py-2 text-sm font-semibold text-dq-navy transition-colors hover:bg-white">{g.title}</a></li>
              ))}
            </ul>
          </nav>
          <div className="space-y-14">
            {FAQ_GROUPS.map((g) => (
              <section key={g.id} id={g.id} aria-labelledby={`${g.id}-h`} className="scroll-mt-24">
                <h2 id={`${g.id}-h`} className="dq-h2 text-dq-navy">{g.title}</h2>
                <p className="mt-1 text-dq-navy/65">{g.blurb}</p>
                <div className="mt-6 space-y-3">
                  {g.items.map((f) => (
                    <details key={f.id} id={f.id} className="dq-faq dq-glass-light scroll-mt-24 rounded-xl px-5 py-4">
                      <summary className="flex cursor-pointer items-center justify-between gap-4 font-semibold text-dq-navy">{f.q}<ChevronRight className="dq-faq-icon h-4 w-4 shrink-0 rotate-90 text-dq-saffron-hover" aria-hidden /></summary>
                      <Answer text={f.a} />
                    </details>
                  ))}
                </div>
              </section>
            ))}
            <div className="dq-glass-light flex flex-col items-start gap-4 rounded-2xl p-6 sm:flex-row sm:items-center sm:justify-between">
              <div><p className="font-brand text-lg font-bold text-dq-navy">Still have a question?</p><p className="text-sm text-dq-navy/70">{EKLAVYA_NAME} answers in seconds, and can connect you with our team.</p></div>
              <div className="flex flex-wrap gap-3">
                <OpenEklavyaButton className="dq-btn-saffron inline-flex items-center gap-2 rounded-lg px-5 py-2.5 text-sm"><MessageCircle className="h-4 w-4" />Chat with {EKLAVYA_NAME}</OpenEklavyaButton>
                <Link href="/company/contact" className="inline-flex items-center gap-2 rounded-lg border border-dq-line bg-white px-5 py-2.5 text-sm font-semibold text-dq-navy">Contact us</Link>
              </div>
            </div>
          </div>
        </div>
      </section>
    </>
  );
}
