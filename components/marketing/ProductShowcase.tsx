import Image from "next/image";
import Link from "@/components/marketing/MLink";
import { ArrowRight, Info } from "lucide-react";
import { Reveal } from "@/components/marketing/Reveal";
import { FlowSteps } from "@/components/marketing/EditorialBlocks";
import { VISUALS, type VisualKey } from "@/lib/marketing/visuals";

const TILES: { key: VisualKey; title: string; text: string; href: string; size: "big" | "wide" | "small" }[] = [
  { key: "commandCentre", title: "Principal Command Centre", text: "Attendance, fees, academics and what needs attention today, on one screen.", href: "/platform/principal-command-centre", size: "big" },
  { key: "parentTrio", title: "Parent portal", text: "Attendance, homework, notices and fees for every child.", href: "/platform/role-portals", size: "small" },
  { key: "fees", title: "Fees and ClearPay", text: "UPI, card and net banking, with an instant receipt.", href: "/platform/fee-management", size: "small" },
  { key: "admissions", title: "Admissions", text: "From first enquiry to enrolment in one click.", href: "/platform/admission-management", size: "small" },
  { key: "ai", title: "School AI", text: "Ask in English or Hindi. Drafts wait for approval.", href: "/platform/school-ai-companion", size: "small" },
  { key: "exams", title: "Exams and report cards", text: "Marks entry, results and A4 report cards.", href: "/platform/report-cards", size: "wide" },
  { key: "hr", title: "HR and payroll", text: "Staff, leave and monthly payroll.", href: "/platform/hr-and-payroll", size: "small" },
  { key: "studentApp", title: "Student workspace", text: "Classes, homework and results in one place.", href: "/platform/homework-and-academic-intel", size: "small" },
];

const SPAN = { big: "md:col-span-2 md:row-span-2", wide: "md:col-span-2", small: "" } as const;

/** Home page: the platform as a gallery of real screens (sample data), then the four steps to go live. */
export function ProductShowcase() {
  return (
    <>
      <section id="see-it" className="dq-sec-ivory relative overflow-hidden">
        <div className="mx-auto max-w-[84rem] px-5 py-24 md:py-32">
          <Reveal className="grid items-end gap-6 lg:grid-cols-[1.1fr_1fr]">
            <div>
              <p className="dq-eyebrow text-dq-saffron-hover">See it in action</p>
              <h2 className="dq-h2 mt-3 text-dq-navy">One platform. Every corner of the school.</h2>
            </div>
            <p className="dq-lead text-dq-charcoal/80">The principal&apos;s desk, the fee counter, the admissions office, the staff room and every parent&apos;s phone share one set of records. Tap any screen to see how that part works.</p>
          </Reveal>
          <ul className="mt-14 grid auto-rows-[20rem] gap-5 sm:grid-cols-2 md:auto-rows-[18rem] md:grid-cols-4 lg:auto-rows-[20rem]">
            {TILES.map((t, i) => {
              const v = VISUALS[t.key];
              return (
                <Reveal as="li" key={t.title} delay={((i % 4) + 1) as 1 | 2 | 3 | 4} className={`${SPAN[t.size]} min-h-0`}>
                  <Link href={t.href} className="dq-shot group flex h-full flex-col overflow-hidden rounded-[1.75rem] bg-white">
                    <span className="relative block min-h-0 flex-1 overflow-hidden bg-dq-ivory">
                      <Image src={v.src} alt={v.alt} fill sizes={t.size === "small" ? "(min-width: 768px) 22vw, 100vw" : "(min-width: 768px) 46vw, 100vw"} className="object-cover object-top transition-transform duration-700 group-hover:scale-[1.05]" />
                    </span>
                    <span className="block border-t border-dq-line px-5 py-4">
                      <span className="flex items-center justify-between gap-3">
                        <span className={`font-bold text-dq-navy ${t.size === "big" ? "text-xl" : "text-base"}`}>{t.title}</span>
                        <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-dq-saffron/10 text-dq-saffron-hover transition-colors group-hover:bg-dq-saffron group-hover:text-white"><ArrowRight className="h-4 w-4" aria-hidden /></span>
                      </span>
                      <span className="mt-1 block text-sm leading-snug text-dq-charcoal/75">{t.text}</span>
                    </span>
                  </Link>
                </Reveal>
              );
            })}
          </ul>
          <p className="mt-6 inline-flex items-center gap-1.5 text-sm text-dq-charcoal/70"><Info className="h-4 w-4" aria-hidden />Screens are illustrations with sample data, not a real school.</p>
        </div>
      </section>

      <section className="dq-sec-white">
        <div className="mx-auto max-w-[84rem] px-5 py-20 md:py-28">
          <Reveal className="mx-auto max-w-3xl text-center">
            <p className="dq-eyebrow text-dq-saffron-hover">From sign-up to go-live</p>
            <h2 className="dq-h2 mt-3 text-dq-navy">Your school, running on DronaIQ in four steps.</h2>
            <p className="dq-lead mx-auto mt-4 text-dq-charcoal/80">No installation and no hardware. Most of the setup is filling in what your office already knows, and our team helps at every step.</p>
          </Reveal>
          <div className="mt-14">
            <FlowSteps
              steps={[
                { icon: "UserPlus", title: "Sign up free", text: "Create your school's account in minutes. The 14-day trial needs no card." },
                { icon: "Building", title: "Set up the school", text: "Classes, sections, fee plans and the website theme, guided screen by screen." },
                { icon: "FileSpreadsheet", title: "Bring your records", text: "Import students, parents and staff from the sheets you already keep." },
                { icon: "Rocket", title: "Invite everyone", text: "Teachers, parents and students each get their own portal through a one-time invitation link." },
              ]}
            />
          </div>
          <div className="mt-12 flex flex-wrap justify-center gap-3">
            <Link href="/signup" className="dq-btn-saffron dq-sheen inline-flex items-center gap-2 rounded-lg px-7 py-3.5">Start your free trial<ArrowRight className="h-4 w-4" /></Link>
            <Link href="/support" className="dq-btn-outline inline-flex items-center rounded-lg px-7 py-3.5 font-semibold">How onboarding help works</Link>
          </div>
        </div>
      </section>
    </>
  );
}
