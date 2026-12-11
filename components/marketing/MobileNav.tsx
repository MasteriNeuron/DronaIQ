"use client";
import { useEffect, useRef, useState } from "react";
import Link from "@/components/marketing/MLink";
import { ArrowRight, ChevronDown, Menu, X } from "lucide-react";

export type NavGroup = { label: string; href?: string; items: { href: string; label: string; status?: string }[] };

/** Full-screen slide drawer with an accordion per group. Closes when any link inside it is used. */
export function MobileNav({ groups }: { groups: NavGroup[] }) {
  const [open, setOpen] = useState(false);
  const openBtn = useRef<HTMLButtonElement>(null), closeBtn = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    // focus moves into the drawer, and goes back to the menu button when it closes
    closeBtn.current?.focus();
    const opener = openBtn.current;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    window.addEventListener("keydown", onKey);
    return () => { document.body.style.overflow = prev; window.removeEventListener("keydown", onKey); opener?.focus(); };
  }, [open]);
  return (
    <div className="xl:hidden">
      <button ref={openBtn} type="button" aria-label="Open menu" aria-expanded={open} aria-controls="mobile-drawer" onClick={() => setOpen(true)} className="grid h-10 w-10 place-items-center rounded-lg text-dq-navy hover:bg-dq-navy/10"><Menu className="h-5 w-5" /></button>
      {open ? (
        <div id="mobile-drawer" role="dialog" aria-modal="true" aria-label="Site menu" className="dq-drawer fixed inset-0 z-[80] flex flex-col bg-dq-navy text-white">
          <div className="flex items-center justify-between border-b border-white/10 px-4 py-3">
            <span className="font-brand text-lg font-bold">Drona<span className="text-dq-saffron">IQ</span></span>
            <button ref={closeBtn} type="button" aria-label="Close menu" onClick={() => setOpen(false)} className="grid h-10 w-10 place-items-center rounded-lg hover:bg-white/10"><X className="h-5 w-5" /></button>
          </div>
          <div className="flex-1 overflow-y-auto px-4 py-3" onClick={(e) => { if ((e.target as HTMLElement).closest("a")) setOpen(false); }}>
            {groups.map((g) => g.items.length === 0 && g.href ? (
              <Link key={g.label} href={g.href} className="flex items-center justify-between border-b border-white/10 py-3.5 text-base font-semibold">{g.label}<ArrowRight className="h-4 w-4 text-dq-saffron" /></Link>
            ) : (
              <details key={g.label} className="dq-faq border-b border-white/10">
                <summary className="flex items-center justify-between py-3.5 text-base font-semibold">{g.label}<ChevronDown className="dq-chev h-4 w-4 text-white/60" /></summary>
                <ul className="pb-3 pl-2">
                  {g.href ? <li><Link href={g.href} className="block py-2 text-sm font-semibold text-dq-saffron">Explore all</Link></li> : null}
                  {g.items.map((i) => (<li key={`${i.href}-${i.label}`}><Link href={i.href} className="flex items-center justify-between gap-2 py-2 text-sm text-white/80"><span>{i.label}</span>{i.status ? <span className="rounded-full bg-white/10 px-2 py-0.5 text-[10px] text-white/70">{i.status}</span> : null}</Link></li>))}
                </ul>
              </details>
            ))}
          </div>
          <div className="grid grid-cols-2 gap-3 border-t border-white/10 p-4">
            <Link href="/login" onClick={() => setOpen(false)} className="dq-btn-ghost rounded-lg px-4 py-3 text-center text-sm font-semibold">Sign In</Link>
            <Link href="/signup" onClick={() => setOpen(false)} className="dq-btn-saffron dq-sheen inline-flex items-center justify-center gap-1.5 rounded-lg px-4 py-3 text-sm">Start Free Trial<ArrowRight className="h-4 w-4" /></Link>
          </div>
        </div>
      ) : null}
    </div>
  );
}
