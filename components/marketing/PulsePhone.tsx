import Image from "next/image";
import { BellRing, CheckCheck, IndianRupee, Info, Mic, Plus, UserPlus, Users, type LucideIcon } from "lucide-react";

const LINES: { icon: LucideIcon; label: string; text: string }[] = [
  { icon: Users, label: "Attendance", text: "94% present. Class VII-B is low." },
  { icon: IndianRupee, label: "Fee collection", text: "₹1.8 lakh collected yesterday." },
  { icon: UserPlus, label: "Admissions", text: "4 new enquiries. 2 need a follow-up today." },
  { icon: BellRing, label: "Document expiry", text: "Fire safety certificate expires in 7 days." },
];

/** A realistic phone showing the principal's 9 AM WhatsApp digest. All figures are sample data. */
export function PulsePhone({ className = "" }: { className?: string }) {
  return (
    <figure className={className}>
      <div className="dq-phone mx-auto w-[19.5rem]">
        <span className="dq-phone-notch" aria-hidden />
        <div className="dq-phone-screen">
          <div className="flex items-center justify-between bg-dq-navy px-5 pb-1 pt-3 text-[11px] font-semibold text-white/90"><span className="tabular">9:00</span><span aria-hidden>5G</span></div>
          <div className="flex items-center gap-3 bg-dq-navy px-4 pb-3 pt-1.5 text-white">
            <Image src="/brand/dronaiq-badge.webp" alt="" width={36} height={36} className="rounded-full" />
            <div className="min-w-0"><p className="font-brand text-sm font-bold">DronaIQ Pulse</p><p className="text-[11px] text-white/65">Business account</p></div>
          </div>
          <div className="dq-chat-bg min-h-[25rem] space-y-3 px-3 py-4">
            <p className="mx-auto w-fit rounded-md bg-white/80 px-2.5 py-1 text-[10px] font-semibold text-dq-charcoal/70">Today</p>
            <div className="dq-bubble p-3.5">
              <p className="font-brand text-[13px] font-bold text-dq-navy">Good morning, Principal</p>
              <ul className="mt-2.5 space-y-2.5">
                {LINES.map(({ icon: I, label, text }) => (
                  <li key={label} className="flex items-start gap-2.5">
                    <span className="mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-md bg-dq-sand text-dq-navy"><I className="h-3.5 w-3.5" /></span>
                    <span className="text-[12.5px] leading-snug text-dq-charcoal"><span className="block text-[10px] font-bold uppercase tracking-wide text-dq-saffron-hover">{label}</span>{text}</span>
                  </li>
                ))}
              </ul>
              <p className="mt-3 flex items-center justify-end gap-1 text-[10px] text-dq-charcoal/70"><span className="tabular">9:00 AM</span><CheckCheck className="h-3.5 w-3.5 text-sky-600" /></p>
            </div>
          </div>
          <div className="flex items-center gap-2 bg-[#F6F1E6] px-3 py-2.5"><Plus className="h-5 w-5 text-dq-charcoal/70" /><span className="flex-1 rounded-full bg-white px-3 py-1.5 text-[11px] text-dq-charcoal/45">Message</span><Mic className="h-5 w-5 text-dq-charcoal/70" /></div>
        </div>
      </div>
      <figcaption className="mt-4 flex justify-center"><span className="dq-chip-sample"><Info className="h-3 w-3" />Sample data</span></figcaption>
    </figure>
  );
}
