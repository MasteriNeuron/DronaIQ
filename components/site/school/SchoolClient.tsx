"use client";
import { useEffect, useRef, useState } from "react";
import { ArrowUp, ChevronDown, Menu, X } from "lucide-react";
import type { NavGroup } from "@/lib/site/school/aarohan";

/** Floating scroll-to-top button, shown after the first screenful. */
export function ScrollTop() {
  const [show, setShow] = useState(false);
  useEffect(() => {
    const on = () => setShow(window.scrollY > 700);
    on();
    window.addEventListener("scroll", on, { passive: true });
    return () => window.removeEventListener("scroll", on);
  }, []);
  if (!show) return null;
  return (
    <button type="button" aria-label="Back to top" onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })} className="fixed bottom-5 right-4 z-40 grid h-12 w-12 place-items-center rounded-full bg-accent text-on-accent shadow-xl transition-transform hover:-translate-y-1 md:right-6">
      <ArrowUp className="h-5 w-5" />
    </button>
  );
}

/** Slide-in mobile menu with an accordion per group. Closes on any link. */
export function SchoolMobileNav({ nav, name, applyHref }: { nav: NavGroup[]; name: string; applyHref: string }) {
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const wasOpenRef = useRef(false);
  useEffect(() => {
    if (!open) {
      if (wasOpenRef.current) {
        wasOpenRef.current = false;
        triggerRef.current?.focus();
      }
      return;
    }
    wasOpenRef.current = true;
    closeRef.current?.focus();
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    window.addEventListener("keydown", onKey);
    return () => { document.body.style.overflow = prev; window.removeEventListener("keydown", onKey); };
  }, [open]);
  const trapFocus = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== "Tab") return;
    const focusable = Array.from(event.currentTarget.querySelectorAll<HTMLElement>("button:not([disabled]), a[href], summary"));
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last?.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first?.focus();
    }
  };
  return (
    <div className="lg:hidden">
      <button ref={triggerRef} type="button" aria-label="Open menu" aria-controls="school-mobile-menu" aria-expanded={open} onClick={() => setOpen(true)} className="grid h-11 w-11 place-items-center rounded-xl border border-line text-primary"><Menu className="h-5 w-5" /></button>
      {open ? (
        <div id="school-mobile-menu" role="dialog" aria-modal="true" aria-label="Site menu" onKeyDown={trapFocus} className="fixed inset-0 z-[80] flex flex-col bg-primary text-on-primary">
          <div className="flex items-center justify-between border-b border-white/15 px-4 py-3"><span className="font-bold">{name}</span>
            <button ref={closeRef} type="button" aria-label="Close menu" onClick={() => setOpen(false)} className="grid h-11 w-11 place-items-center rounded-xl hover:bg-white/10"><X className="h-5 w-5" /></button></div>
          <div className="flex-1 overflow-y-auto px-4 py-2" onClick={(e) => { if ((e.target as HTMLElement).closest("a")) setOpen(false); }}>
            {nav.map((g) => g.items?.length ? (
              <details key={g.label} className="border-b border-white/10">
                <summary className="flex cursor-pointer list-none items-center justify-between py-4 text-lg font-semibold">{g.label}<ChevronDown className="h-5 w-5 opacity-70" /></summary>
                <ul className="pb-3 pl-2">{g.items.map((i) => (<li key={`${g.label}-${i.label}`}><a href={i.href} className="block py-2 text-[15px] opacity-90">{i.label}</a></li>))}</ul>
              </details>
            ) : (<a key={g.label} href={g.href} className="block border-b border-white/10 py-4 text-lg font-semibold">{g.label}</a>))}
          </div>
          <div className="border-t border-white/15 p-4"><a href={applyHref} onClick={() => setOpen(false)} className="site-btn w-full justify-center">Apply for Admission</a></div>
        </div>
      ) : null}
    </div>
  );
}
