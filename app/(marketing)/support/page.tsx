import type { Metadata } from "next";
import Link from "@/components/marketing/MLink";
import { ArrowRight, Mail, MessageCircle, Sparkles } from "lucide-react";
import { Hero } from "@/components/marketing/PageParts";
import { Band, FactStrip, FlowSteps, IconCards } from "@/components/marketing/EditorialBlocks";
import { OpenEklavyaButton } from "@/components/eklavya/OpenEklavyaButton";
import { JsonLdScript } from "@/components/seo/JsonLdScript";
import { buildBreadcrumbListSchema } from "@/lib/seo/schema";
import { buildMarketingMetadata } from "@/lib/seo/metadata";
import { waLink } from "@/lib/marketing/site";
import { COMPANY_FACTS } from "@/lib/legal/company";
import { POLICIES, legalHref } from "@/lib/legal/policies";

export const metadata: Metadata = buildMarketingMetadata({
  path: "/support",
  title: "Support",
  description: "DronaIQ support for schools: Eklavya AI help at any hour, tickets acknowledged within a day, WhatsApp and email in English and Hindi, and onboarding help.",
});

const TARGETS: [string, string, string][] = [
  ["Urgent", "The school cannot sign in, fee collection or the website is down, or a data-protection concern", "Response within 4 working hours"],
  ["High", "A module is not working for many people", "Response within 1 working day"],
  ["Normal", "How-to questions and smaller issues", "Response within 2 working days"],
  ["Suggestions", "New features and improvements", "Reviewed every month"],
];

/** The support centre: how to get help, how fast we respond, how a ticket moves, and where to help yourself. */
export default function SupportPage() {
  const btn = "inline-flex items-center gap-2 rounded-lg px-5 py-3 font-semibold";
  return (
    <>
      <JsonLdScript data={buildBreadcrumbListSchema([{ name: "Home", path: "/" }, { name: "Support", path: "/support" }])} />
      <Hero
        trail={[{ label: "Support" }]}
        title="Support that understands schools"
        tagline="Ask Eklavya at any hour, raise a ticket, or talk to our team on WhatsApp or email, in English or Hindi. Every request gets a reference number and a named owner."
        iconKey="Headphones"
        actions={(
          <>
            <OpenEklavyaButton className={`dq-btn-saffron dq-sheen ${btn}`}><Sparkles className="h-4 w-4" />Ask Eklavya now</OpenEklavyaButton>
            <a href={waLink("Hello DronaIQ support, I need help with:")} rel="noopener" className={`${btn} border border-white/30 hover:bg-white/10`}><MessageCircle className="h-4 w-4" />WhatsApp</a>
            <a href={`mailto:${COMPANY_FACTS.supportEmail}`} className={`${btn} border border-white/30 hover:bg-white/10`}><Mail className="h-4 w-4" />Email</a>
          </>
        )}
      />
      <FactStrip facts={[
        { value: "24 x 7", label: "Eklavya AI help" },
        { value: "< 24 h", label: "Ticket acknowledgement" },
        { value: "2", label: "Languages: English, Hindi" },
        { value: "Mon to Sat", label: "Team on duty, 9:30 to 6:30 IST" },
      ]} />
      <Band tone="ivory" eyebrow="Ways to reach us" title="Pick whatever is fastest for you" intro={`Our team is on duty ${COMPANY_FACTS.supportHours}. Eklavya answers at any hour and hands over to a person when you need one.`}>
        <IconCards cols={4} items={[
          { icon: "Bot", title: "Eklavya, instantly", text: "Our AI assistant knows every DronaIQ module, plan and setup step. Tap Ask Eklavya at the bottom of any page." },
          { icon: "Ticket", title: "A support ticket", text: "From Eklavya choose Create a ticket. You get an EK reference number and email updates until it is closed." },
          { icon: "MessageCircle", title: "WhatsApp", text: "Message our team during support hours. Share your school name and the EK number if you have one." },
          { icon: "Mail", title: "Email", text: `Write to ${COMPANY_FACTS.supportEmail}. Best for detailed questions, screenshots and invoices.` },
        ]} />
      </Band>
      <section className="bg-white">
        <div className="mx-auto max-w-[84rem] px-5 py-14 md:py-20">
          <p className="dq-eyebrow text-dq-saffron-hover">Response times</p>
          <h2 className="dq-h2 mt-2 text-dq-navy">How fast we respond</h2>
          <div className="mt-8 overflow-x-auto rounded-2xl border border-dq-line">
            <table className="w-full min-w-[36rem] text-left">
              <thead className="bg-dq-navy text-white"><tr><th scope="col" className="px-5 py-3">Priority</th><th scope="col" className="px-5 py-3">For example</th><th scope="col" className="px-5 py-3">Our target</th></tr></thead>
              <tbody className="divide-y divide-dq-line bg-white">
                {TARGETS.map(([p, e, t]) => (
                  <tr key={p}><td className="px-5 py-4 font-bold text-dq-navy">{p}</td><td className="px-5 py-4 text-dq-charcoal/85">{e}</td><td className="px-5 py-4 font-semibold text-dq-saffron-hover">{t}</td></tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="mt-4 text-sm text-dq-charcoal/70">Working hours: {COMPANY_FACTS.supportHours}. A child-safety or data-breach concern is handled immediately, at any hour.</p>
        </div>
      </section>
      <Band tone="ivory" eyebrow="How it works" title="What happens after you ask for help">
        <FlowSteps steps={[
          { icon: "MessageCircle", title: "You ask", text: "Through Eklavya, WhatsApp or email." },
          { icon: "Ticket", title: "Reference number", text: "An EK number and an owner on our team, within 24 hours." },
          { icon: "Wrench", title: "We investigate", text: "We reproduce it, fix it or explain the steps." },
          { icon: "CheckCircle2", title: "You confirm", text: "We close it only when it works for you." },
        ]} />
      </Band>
      <Band tone="white" eyebrow="Getting started" title="Onboarding help for new schools" intro="With Turnkey launch, our team sets DronaIQ up with you. Without it, Eklavya and our guides walk you through each step.">
        <FlowSteps steps={[
          { icon: "Rocket", title: "Set up the school", text: "Sign up, choose a theme, add classes and sections." },
          { icon: "FileSpreadsheet", title: "Bring your records", text: "Students, parents and staff from your sheets." },
          { icon: "Users", title: "Invite everyone", text: "One link per teacher and parent, by WhatsApp or email." },
          { icon: "GraduationCap", title: "Train the team", text: "Short sessions for office staff and teachers." },
          { icon: "BadgeCheck", title: "Go live", text: "Website, fees and portals running; a check-in after the first month." },
        ]} />
      </Band>
      <Band tone="ivory" eyebrow="Help yourself" title="Answers you can read right now">
        <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {[["FAQ", "/faq", "Plans, trial, modules, sign-in and support."], ["Product tour", "/resources/product-tour", "See every workspace in a few minutes."], ["Guides", "/resources/guides", "Step-by-step guides for school leaders."], ["Help centre", "/resources/help-centre", "Common tasks and fixes."]].map(([t, h, d]) => (
            <li key={t}><Link href={h!} className="dq-glass-light flex h-full flex-col rounded-2xl p-5"><span className="flex items-center gap-1 font-bold text-dq-navy">{t}<ArrowRight className="h-4 w-4 text-dq-saffron" /></span><span className="mt-1 text-sm text-dq-charcoal/70">{d}</span></Link></li>
          ))}
        </ul>
        <p className="mt-8 text-sm text-dq-charcoal/70">Policies: {POLICIES.map((p, i) => <span key={p.slug}>{i ? " · " : ""}<Link href={legalHref(p.slug)} className="font-semibold text-dq-navy underline-offset-2 hover:underline">{p.short}</Link></span>)}</p>
      </Band>
    </>
  );
}
