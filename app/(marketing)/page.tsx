import type { Metadata } from "next";
import Link from "@/components/marketing/MLink";
import Image from "next/image";
import {
  ArrowRight, BellRing, ChevronRight, BookOpen, Check, Database, FileCheck, GraduationCap, ImageOff, Info, IndianRupee, Network, ShieldCheck, Sparkles, UserPlus, Users, Flame,
  type LucideIcon,
} from "lucide-react";
import { QUOTES } from "@/lib/marketing/catalog";
import { buildMarketingMetadata } from "@/lib/seo/metadata";
import { buildFaqPageSchema, buildOrganizationSchema, buildSoftwareApplicationSchema, buildWebsiteSchema } from "@/lib/seo/schema";
import { faqById, plainAnswer } from "@/lib/eklavya/faq";
import { FaqAnswer } from "@/components/marketing/FaqAnswer";
import { JsonLdScript } from "@/components/seo/JsonLdScript";
import { Reveal } from "@/components/marketing/Reveal";
import { OrnamentDivider } from "@/components/marketing/HeritageArt";
import { PlatformBento } from "@/components/marketing/PlatformBento";
import { DesignGallery } from "@/components/marketing/DesignGallery";
import { DESIGN_COMBINATIONS, LAYOUT_COUNT, PALETTE_COUNT } from "@/lib/site/design";
import { PulsePhone } from "@/components/marketing/PulsePhone";
import { ContactCard } from "@/components/marketing/ContactCard";
import { ProductShowcase } from "@/components/marketing/ProductShowcase";
import { OurWork } from "@/components/marketing/OurWork";

export const metadata: Metadata = buildMarketingMetadata({
  path: "/",
  title: { absolute: "DronaIQ — School ERP, Management Software & Websites for Indian Schools" },
  description: "DronaIQ is school management software (school ERP) for Indian K-12 schools: website, CBSE disclosure, admissions, fees, 4 role portals, HR payroll and bilingual AI on one platform.",
  image: "default",
});

const RIBBON = [
  "4 Role Portals",
  "Bilingual School AI",
  "Ops Early-Warning",
  "CBSE Appendix IX",
  "UPI & Gateway Fees",
  "Double-Entry Accounting",
  "HR & Payroll",
  "TallyPrime",
  "DPDP Consent",
];

const STAGES: { roman: string; photo: string; fit: string; icon: LucideIcon; title: string; body: string }[] = [
  { roman: "I", photo: "/photos/charan.webp", fit: "contain", icon: Flame, title: "The Guru and the Shishya", body: "Learning began in a relationship. The teacher taught by example, and the student learned by attention." },
  { roman: "II", photo: "/photos/lotus.jpg", fit: "cover", icon: BookOpen, title: "The value of knowledge", body: "Vidya was never only about information. It shaped judgement, humility and the freedom to think." },
  { roman: "III", photo: "/photos/school/students-campus.webp", fit: "cover", icon: GraduationCap, title: "The modern school", body: "Today's schools serve hundreds of families, with records, fees, admissions and public obligations to manage." },
  { roman: "IV", photo: "/photos/school/science-team.webp", fit: "cover", icon: Network, title: "The connected institution", body: "One workspace joins the website, enquiries, payments, accounts and compliance, so nothing depends on memory." },
  { roman: "V", photo: "/photos/school/robotics.webp", fit: "cover", icon: Sparkles, title: "The future of school operations", body: "Leaders spend less time chasing numbers and more time with teachers and children. This is what DronaIQ works toward." },
];

const TRUST: { icon: LucideIcon; title: string; body: string }[] = [
  { icon: FileCheck, title: "CBSE Appendix IX public disclosure", body: "Capture the mandatory details once and publish them on your school website, with a completeness check." },
  { icon: BellRing, title: "Document expiry alerts", body: "Fire, water and affiliation documents trigger reminders at 60, 30 and 7 days." },
  { icon: ImageOff, title: "Parental photo-consent controls", body: "A student photo cannot go public without a consent record. The database enforces the rule." },
  { icon: Database, title: "Strict per-school isolation", body: "Strict per-school data isolation ensures no school can ever see another school's records." },
];

function SampleChip({ light }: { light?: boolean }) {
  return <span className={`dq-chip-sample ${light ? "dq-chip-sample-light" : ""}`}><Info className="h-3 w-3" />Sample data</span>;
}

function HeroComposition() {
  return (
    <div className="relative mx-auto w-full max-w-[26rem]" aria-label="The Charan, the feet of the Guru, a symbol of humility before knowledge">
      <span className="dq-glow-ring absolute inset-x-[-8%] inset-y-[6%] rounded-full" aria-hidden />
      <Image src="/photos/charan.webp" alt="Illustration of a pair of ornamented footprints, a symbol of reverence for the teacher" width={562} height={760} preload fetchPriority="high" sizes="(min-width: 1024px) 21.5rem, calc(82vw - 2rem)" className="dq-cutout relative mx-auto h-auto w-[82%]" />
      <div className="mt-7 text-center">
        <p lang="sa" className="dq-sanskrit text-xl leading-snug text-dq-navy md:text-[1.4rem]">{QUOTES.vagartha.sa}<br />{QUOTES.vagartha.sa2}</p>
        <p className="dq-serif-i mt-2 text-[17px] leading-snug text-dq-saffron-hover">{QUOTES.vagartha.translit}<br />{QUOTES.vagartha.translit2}</p>
        <p className="dq-serif mt-2 text-lg leading-snug text-dq-navy/80">{QUOTES.vagartha.en2}</p>
        <p className="mt-2 text-xs font-semibold uppercase tracking-[0.14em] text-dq-charcoal/70">{QUOTES.vagartha.source}</p>
      </div>
    </div>
  );
}

/** The questions people (and search engines) ask first about DronaIQ, answered on the home page itself. Taken from the one FAQ source. */
const HOME_FAQ = ["what-is-dronaiq", "name", "who-is-it-for", "start-trial", "see-demo", "hindi"].map((id) => faqById(id)).filter((f): f is NonNullable<typeof f> => Boolean(f));

export default function Home() {
  return (
    <main id="main">
      <JsonLdScript
        data={[
          buildOrganizationSchema(),
          buildWebsiteSchema(),
          buildSoftwareApplicationSchema({
            name: "DronaIQ School Operating System",
            description:
              "School operating system uniting Aurora campus websites, CBSE Appendix IX public disclosure, admissions, 4 role portals, ClearPay fee collection, double-entry accounting, HR payroll, and bilingual School AI.",
            path: "/",
            featureList: [
              "4 Role Portals (Principal, Teacher, Student, Parent)",
              "Aurora School Website & CBSE Appendix IX Disclosure",
              "Admissions & One-Click Enrolment",
              "ClearPay UPI Fee Collection & TallyPrime Sync",
              "Bilingual School AI Companion & 7-Area Campus Scans",
            ],
          }),
          buildFaqPageSchema("/", HOME_FAQ.map((f) => ({ q: f.q, a: plainAnswer(f.a) }))),
        ]}
      />
      {/* 02 Hero */}
      <section className="dq-hero-light relative overflow-hidden">
        <div className="dq-jaali dq-jaali-light" aria-hidden />
        <div className="dq-orb dq-orb-saffron dq-orb-lg -right-32 top-0 opacity-60" aria-hidden />
        <div className="relative mx-auto grid max-w-[76rem] items-center gap-14 px-5 pb-16 pt-10 lg:gap-24 xl:pl-10 lg:grid-cols-[1.05fr_0.95fr] lg:pb-20 lg:pt-12">
          <div>
            <p className="dq-eyebrow flex items-center gap-3 text-dq-saffron-hover"><span className="h-px w-10 bg-dq-saffron" />Where heritage meets the future</p>
            <h1 className="dq-display mt-6 text-dq-navy">Honouring the wisdom of education. <span className="dq-serif-i text-dq-saffron">Empowering its future.</span></h1>
            <p className="dq-lead mt-6 text-dq-charcoal/80">DronaIQ brings your school&apos;s digital presence and everyday operations together, helping school leaders create better experiences for their communities.</p>
            <div className="mt-9 flex flex-wrap gap-3.5">
              <Link href="/platform" className="dq-btn-saffron dq-sheen inline-flex items-center gap-2 rounded-lg px-7 py-3.5 text-base">Explore DronaIQ<ArrowRight className="h-4 w-4" /></Link>
              <Link href="/company/contact" className="dq-btn-outline inline-flex items-center rounded-lg px-7 py-3.5 text-base font-semibold">Book a Demo</Link>
            </div>
            <p className="mt-6 text-sm text-dq-charcoal/70">14-day free trial. Hindi and English. <Link href="/signup" className="font-semibold text-dq-saffron-hover underline underline-offset-4">Start free</Link>, or <Link href="/login" className="font-semibold text-dq-navy underline underline-offset-4">sign in</Link>.</p>
          </div>
          <HeroComposition />
        </div>
        <div className="relative border-t border-dq-navy/10 bg-white/70 backdrop-blur">
          <ul className="mx-auto flex max-w-[84rem] flex-wrap items-center justify-center gap-x-10 gap-y-3 px-5 py-5 text-sm font-semibold text-dq-navy/80">
            {RIBBON.map((t) => (<li key={t} className="flex items-center gap-2"><Check className="h-4 w-4 text-dq-saffron" />{t}</li>))}
          </ul>
        </div>
      </section>

      {/* 03 Knowledge philosophy */}
      <section className="dq-sec-sand relative overflow-hidden">
        <div className="dq-jaali dq-jaali-light" aria-hidden />
        <div className="relative mx-auto grid max-w-[84rem] items-center gap-14 px-5 py-24 md:py-32 lg:grid-cols-[0.85fr_1.15fr]">
          <Reveal className="mx-auto w-full max-w-md">
            <div className="dq-photo-frame dq-photo-warm aspect-[4/5]">
              <Image src="/photos/lotus.jpg" alt="Sculpted white and gold lotus ornaments" fill sizes="(min-width: 1024px) 28rem, calc(100vw - 2.5rem)" className="object-cover object-top" />
            </div>
          </Reveal>
          <Reveal delay={1}>
            <p className="dq-eyebrow text-dq-saffron-hover">Rooted in wisdom. Built for tomorrow.</p>
            <h2 lang="sa" className="dq-sanskrit mt-6 text-5xl leading-tight text-dq-navy md:text-6xl xl:text-7xl">{QUOTES.vimuktaye.sa}</h2>
            <p className="dq-serif-i mt-4 text-2xl text-dq-saffron-hover md:text-3xl">{QUOTES.vimuktaye.translit}</p>
            <OrnamentDivider className="mt-8 max-w-sm" />
            <p className="dq-serif mt-8 text-3xl text-dq-navy md:text-5xl">&ldquo;{QUOTES.vimuktaye.en}&rdquo;</p>
            <p className="dq-lead mt-6 text-dq-charcoal/80">{QUOTES.vimuktaye.context}</p>
            <p className="mt-4 text-sm font-semibold uppercase tracking-[0.14em] text-dq-charcoal/70">{QUOTES.vimuktaye.source}</p>
            <Link href="/philosophy/indian-educational-heritage" className="mt-8 inline-flex items-center gap-2 text-base font-semibold text-dq-navy underline decoration-dq-saffron decoration-2 underline-offset-[6px]">Our philosophy<ArrowRight className="h-4 w-4" /></Link>
          </Reveal>
        </div>
      </section>

      {/* 04 Platform */}
      <section id="platform" className="dq-sec-ivory">
        <div className="mx-auto max-w-[84rem] px-5 py-24 md:py-32">
          <Reveal className="grid items-end gap-6 lg:grid-cols-[1.2fr_1fr]">
            <div><p className="dq-eyebrow text-dq-saffron-hover">The DronaIQ platform</p><h2 className="dq-h2 mt-3 text-dq-navy">Everything your school needs to move forward.</h2></div>
            <p className="dq-lead text-dq-charcoal/80">A complete AI-native operating system across role portals, academics, finance, HR, campus ops, and websites. Each preview below shows an actual shipped capability with sample data.</p>
          </Reveal>
          <div className="mt-14"><PlatformBento /></div>
          <p className="mt-8 flex flex-wrap items-center gap-x-6 gap-y-2 text-sm"><SampleChip light /><Link href="/platform" className="inline-flex items-center gap-1.5 font-semibold text-dq-navy underline decoration-dq-saffron decoration-2 underline-offset-4">See every module and its status<ArrowRight className="h-4 w-4" /></Link></p>
        </div>
      </section>

      {/* 05 Gurukul to digital */}
      <section className="dq-sec-midnight relative overflow-hidden">
        <div className="dq-stars" aria-hidden />
        <div className="relative mx-auto max-w-[84rem] px-5 py-24 md:py-32">
          <Reveal className="mx-auto max-w-3xl text-center">
            <p lang="sa" className="dq-sanskrit text-3xl text-dq-gold-soft md:text-4xl">{QUOTES.jyoti.sa}</p>
            <p className="dq-serif-i mt-2 text-xl text-white/75">{QUOTES.jyoti.translit} &nbsp;&ldquo;{QUOTES.jyoti.en}&rdquo;</p>
            <p className="mt-1 text-xs uppercase tracking-[0.14em] text-white/50">{QUOTES.jyoti.source}</p>
            <OrnamentDivider className="mx-auto my-10 max-w-sm" />
            <h2 className="dq-h2">From the wisdom of the Gurukul to the possibilities of tomorrow.</h2>
          </Reveal>
          <ol className="mt-16 grid items-end gap-4 md:grid-cols-5 md:gap-3">
            {STAGES.map((s, i) => (
              <Reveal as="li" key={s.roman} delay={((i % 4) + 1) as 1 | 2 | 3 | 4} className={`dq-step flex flex-col ${["md:min-h-[19rem]", "md:min-h-[21rem]", "md:min-h-[23rem]", "md:min-h-[25rem]", "md:min-h-[27rem]"][i]}`}>
                <div className={`dq-step-photo ${s.fit === "contain" ? "bg-gradient-to-br from-[#5B1630] to-[#1B2B6B]" : ""}`}>
                  <Image src={s.photo} alt="" fill sizes="(min-width: 1024px) 18rem, calc(100vw - 2.5rem)" className={s.fit === "contain" ? "object-contain p-3" : "object-cover"} />
                  <span className="absolute left-4 top-4 z-10 grid h-10 w-10 place-items-center rounded-full bg-dq-saffron text-white shadow-lg"><s.icon className="h-5 w-5" /></span>
                  <p className="dq-serif absolute bottom-1 right-4 z-10 text-5xl leading-none text-dq-gold-soft">{s.roman}</p>
                </div>
                <div className="p-5">
                  <h3 className="dq-h3">{s.title}</h3>
                  <p className="mt-2 text-[15px] leading-relaxed text-white/75">{s.body}</p>
                </div>
              </Reveal>
            ))}
          </ol>
          <p className="mx-auto mt-14 max-w-2xl text-center text-sm text-white/65">DronaIQ connects teaching workflows, student and parent workspaces, school operations, and leadership oversight on one institutional foundation.</p>
        </div>
      </section>

      {/* 06 Themes */}
      <section id="themes" className="dq-sec-ivory">
        <div className="mx-auto max-w-[84rem] px-5 py-24 md:py-32">
          <Reveal className="mx-auto max-w-3xl text-center"><p className="dq-eyebrow text-dq-saffron-hover">School websites: {LAYOUT_COUNT} layouts, {PALETTE_COUNT} colour palettes</p><h2 className="dq-h2 mt-3 text-dq-navy">Every institution has a story. Give it a digital identity.</h2>
            <p className="dq-lead mx-auto mt-4 text-dq-charcoal/80">Pick a layout, then a colour: {DESIGN_COMBINATIONS.toLocaleString("en-IN")} ready designs, each with a moving photo hero, Hindi and English, and the CBSE disclosure built in. Change the design any time; your notices, photos and admissions stay as they are.</p>
            <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
              <Link href="/demo" className="dq-btn-saffron dq-sheen inline-flex items-center gap-2 rounded-xl px-5 py-3 text-sm">Open the live demo school<ArrowRight className="h-4 w-4" /></Link>
              <Link href="/websites/themes" className="dq-btn-outline inline-flex items-center gap-2 rounded-xl px-5 py-3 text-sm font-semibold">See all {LAYOUT_COUNT} layouts</Link>
            </div>
          </Reveal>
          <Reveal delay={1} className="mt-12"><DesignGallery only={["aurora", "heritage", "campus", "clarity", "gurukul", "bloom"]} /></Reveal>
        </div>
      </section>

      {/* 07 Pulse */}
      <section className="dq-sec-plum relative overflow-hidden">
        <div className="dq-stars" aria-hidden />
        <span className="dq-hill dq-hill-1" aria-hidden /><span className="dq-hill dq-hill-2" aria-hidden />
        <div className="relative mx-auto grid max-w-[84rem] items-center gap-16 px-5 py-24 md:py-32 lg:grid-cols-[1fr_0.9fr]">
          <Reveal>
            <p className="dq-eyebrow text-dq-gold-soft">Principal&apos;s 9 AM Pulse</p>
            <h2 className="dq-h2 mt-3">Lead the day with clarity.</h2>
            <p className="dq-lead mt-5 text-white/80">Before the first bell, the principal receives a short WhatsApp brief with what needs attention. No dashboards to open and no five phone calls.</p>
            <ul className="mt-8 grid gap-4 sm:grid-cols-2">
              {([[Users, "Attendance", "Which classes are low today."], [IndianRupee, "Fee collection", "What was collected yesterday."], [UserPlus, "Admission enquiries", "New leads and who needs a follow-up."], [BellRing, "Document expiry", "Certificates nearing their date."]] as [LucideIcon, string, string][]).map(([I, t, d]) => (
                <li key={t} className="dq-glass-dark flex items-start gap-3.5 rounded-2xl p-5"><span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-gradient-to-br from-[#FF9B45] to-[#E8541A] text-white shadow-lg"><I className="h-5 w-5" /></span><span><span className="block font-semibold">{t}</span><span className="text-sm text-white/70">{d}</span></span></li>
              ))}
            </ul>
            <p className="mt-6 text-sm text-white/60">Delivery on WhatsApp uses the WhatsApp Business add-on and your own business account.</p>
            <Link href="/platform/principal-command-centre" className="dq-btn-ghost mt-6 inline-flex items-center gap-2 rounded-lg px-6 py-3 font-semibold">How the Pulse works<ArrowRight className="h-4 w-4" /></Link>
          </Reveal>
          <Reveal delay={2} className="relative">
            <span className="dq-sun left-1/2 top-[56%] h-[28rem] w-[28rem] -translate-x-1/2 -translate-y-1/2" aria-hidden />
            <span className="dq-sun-ring left-1/2 top-[56%] h-[36rem] w-[36rem] -translate-x-1/2 -translate-y-1/2" aria-hidden />
            <span className="dq-sun-ring left-1/2 top-[56%] h-[44rem] w-[44rem] -translate-x-1/2 -translate-y-1/2" aria-hidden />
            <PulsePhone className="relative" />
          </Reveal>
        </div>
      </section>

      {/* 08 Product gallery and go-live flow */}
      <ProductShowcase />

      {/* 09 Our work */}
      <OurWork />

      {/* 10 Trust */}
      <section id="compliance" className="dq-sec-white">
        <div className="mx-auto grid max-w-[84rem] gap-14 px-5 py-24 md:py-32 lg:grid-cols-[0.9fr_1.4fr]">
          <Reveal>
            <p className="dq-eyebrow text-dq-saffron-hover">Trust and responsibility</p>
            <h2 className="dq-h2 mt-3 text-dq-navy">Care for the data of every child.</h2>
            <p className="dq-lead mt-5 text-dq-charcoal/80">Schools hold sensitive information and public obligations. DronaIQ builds the safeguards into the system, not only the screens.</p>
            <Link href="/dpdp-readiness-check" className="dq-btn-saffron dq-sheen mt-8 inline-flex items-center gap-2 rounded-lg px-6 py-3">Take the 2-minute readiness check<ArrowRight className="h-4 w-4" /></Link>
            <p className="mt-3 text-xs text-dq-charcoal/70">The readiness check is a self-assessment, not legal advice.</p>
          </Reveal>
          <ul className="grid gap-5 sm:grid-cols-2">
            {TRUST.map(({ icon: I, title, body }, i) => (
              <Reveal as="li" key={title} delay={((i % 2) + 1) as 1 | 2} className="dq-glass-light rounded-3xl p-7">
                <span className="grid h-12 w-12 place-items-center rounded-xl bg-dq-navy text-dq-saffron"><I className="h-6 w-6" /></span>
                <h3 className="dq-h3 mt-5 text-dq-navy">{title}</h3><p className="mt-2 text-[15px] leading-relaxed text-dq-charcoal/75">{body}</p>
              </Reveal>
            ))}
          </ul>
        </div>
      </section>

      {/* 10b About DronaIQ, in plain words */}
      <section id="about" className="dq-sec-ivory" aria-labelledby="about-h">
        <div className="mx-auto grid max-w-[84rem] gap-10 px-5 py-20 md:py-28 lg:grid-cols-[0.9fr_1.4fr]">
          <Reveal>
            <p className="dq-eyebrow text-dq-saffron-hover">About DronaIQ</p>
            <h2 id="about-h" className="dq-h2 mt-3 text-dq-navy">School management software, made for Indian schools.</h2>
            <p className="dq-lead mt-5 text-dq-charcoal/80">The short answers to what schools ask us first. <Link href="/faq" className="font-semibold text-dq-saffron-hover underline underline-offset-4">All questions</Link></p>
          </Reveal>
          <div className="space-y-3">
            {HOME_FAQ.map((f) => (
              <details key={f.id} className="dq-faq dq-glass-light rounded-xl px-5 py-4">
                <summary className="flex cursor-pointer items-center justify-between gap-4 font-semibold text-dq-navy">{f.q}<ChevronRight className="dq-faq-icon h-4 w-4 shrink-0 rotate-90 text-dq-saffron-hover" aria-hidden /></summary>
                <FaqAnswer text={f.a} />
              </details>
            ))}
          </div>
        </div>
      </section>

      {/* 11 Final CTA */}
      <section className="dq-sec-night relative overflow-hidden">
        <Image src="/photos/school/students-campus.webp" alt="" fill sizes="100vw" className="object-cover opacity-50" />
        <div className="dq-scrim-night" aria-hidden />
        <div className="dq-stars" aria-hidden />
        <div className="relative mx-auto max-w-[84rem] px-5 py-24 md:py-32"><Reveal className="mx-auto max-w-3xl text-center">
          <h2 className="dq-h2 mt-5">Build a stronger digital foundation for your school.</h2>
          <p className="dq-lead mx-auto mt-5 text-white/80">Start with the website and disclosure layer. Add fees, admissions and the principal&apos;s Pulse when you are ready. Plans start at a published base price, and there is a 14-day free trial. <Link href="/pricing" className="font-semibold text-dq-gold-soft underline underline-offset-4">See pricing</Link>.</p>
          <div className="mt-9 flex flex-wrap items-center justify-center gap-3.5">
            <Link href="/signup" className="dq-btn-saffron dq-sheen inline-flex items-center gap-2 rounded-lg px-8 py-4 text-base">Discover DronaIQ<ArrowRight className="h-4 w-4" /></Link>
            <Link href="/demo" className="dq-btn-ghost inline-flex items-center rounded-lg px-7 py-4 text-base font-semibold">Explore the live demo</Link>
          </div>
          <p className="mt-6 text-sm text-white/55"><ShieldCheck className="mr-1.5 inline h-4 w-4" />Already a customer? <Link href="/login" className="font-semibold text-white underline underline-offset-4">Sign in</Link></p>
        </Reveal>
        <Reveal delay={2} className="mt-16"><ContactCard /></Reveal></div>
      </section>
    </main>
  );
}
