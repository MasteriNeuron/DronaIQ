import Link from "@/components/marketing/MLink";
import Image from "next/image";
import { CalendarCheck, IndianRupee, MessageCircle, MonitorPlay, ArrowRight, type LucideIcon } from "lucide-react";
import { waLink } from "@/lib/marketing/site";

const ROWS: { icon: LucideIcon; label: string; href: string }[] = [
  { icon: CalendarCheck, label: "Book a demo for your school", href: "/company/contact" },
  { icon: MonitorPlay, label: "Explore the live demo school", href: "/demo" },
  { icon: IndianRupee, label: "See pricing and add-ons", href: "/pricing" },
];

/** The DronaIQ "calling card": a raised disc with an orange half-moon, and the main ways to get started. */
export function ContactCard({ className = "" }: { className?: string }) {
  return (
    <div className={`dq-bizcard grid items-center gap-10 px-8 py-12 md:grid-cols-[22rem_1fr] md:px-14 md:py-14 ${className}`}>
      <div className="dq-card-photo hidden lg:block" aria-hidden><Image src="/photos/school/library.webp" alt="" fill quality={90} sizes="30rem" className="object-cover" /></div>
      <span className="dq-orange-half -left-28 top-1/2 hidden h-60 w-60 -translate-y-1/2 md:block" aria-hidden />
      <div className="relative mx-auto grid h-64 w-64 place-items-center md:h-72 md:w-72 md:justify-self-end">
        <div className="dq-disc absolute inset-0" />
        <div className="relative text-center">
          <Image src="/brand/dronaiq-badge.webp" alt="" width={84} height={84} className="mx-auto rounded-full" />
          <p className="font-brand mt-4 text-3xl font-bold tracking-wide text-white">Drona<span className="text-dq-saffron">IQ</span></p>
          <p className="mt-1 text-[11px] font-semibold uppercase tracking-[0.22em] text-white/50">Intelligence on mission</p>
        </div>
      </div>
      <div className="relative lg:pr-[30%]">
        <p className="dq-eyebrow text-dq-saffron">Get started</p>
        <ul className="mt-5 space-y-4">
          {ROWS.map(({ icon: I, label, href }) => (
            <li key={href}><Link href={href} className="group flex items-center gap-4 text-[17px] text-white/85 transition-colors hover:text-white"><span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-white/[0.07] text-white/70 ring-1 ring-white/10 transition-colors group-hover:bg-dq-saffron group-hover:text-[#141414]"><I className="h-[18px] w-[18px]" /></span>{label}<ArrowRight className="h-4 w-4 opacity-0 transition-all group-hover:translate-x-1 group-hover:opacity-100" /></Link></li>
          ))}
          <li><a href={waLink("Hello DronaIQ, I'd like to know more.")} className="group flex items-center gap-4 text-[17px] text-white/85 transition-colors hover:text-white"><span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-white/[0.07] text-white/70 ring-1 ring-white/10 transition-colors group-hover:bg-dq-saffron group-hover:text-[#141414]"><MessageCircle className="h-[18px] w-[18px]" /></span>Chat with us on WhatsApp<ArrowRight className="h-4 w-4 opacity-0 transition-all group-hover:translate-x-1 group-hover:opacity-100" /></a></li>
        </ul>
      </div>
    </div>
  );
}
