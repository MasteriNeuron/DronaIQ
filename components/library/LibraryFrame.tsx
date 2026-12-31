"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { SECTIONS, hrefFor, visibleSections } from "./nav";
import type { Caps } from "./types";

/** Title, one-line purpose and the section tabs. Tabs scroll sideways on a phone; the current one is marked for screen readers. */
export function LibraryFrame({ current, caps, children }: { current: string; caps: Caps; children: ReactNode }) {
  const def = SECTIONS.find((s) => s.slug === current) ?? SECTIONS[0]!;
  return (
    <div className="mx-auto w-full max-w-7xl space-y-5">
      <header>
        <p className="text-xs font-semibold uppercase tracking-wide text-[#167C80]">Library</p>
        <h1 className="mt-0.5 text-xl font-semibold text-[#14283F] sm:text-2xl">{def.label}</h1>
        <p className="mt-1 text-sm text-[#64748B]">{def.blurb}</p>
      </header>
      <nav aria-label="Library sections" className="-mx-1 overflow-x-auto px-1">
        <ul className="flex min-w-max gap-1 border-b border-[#E2E8F0]">
          {visibleSections(caps).map((s) => (
            <li key={s.slug || "home"}>
              <Link href={hrefFor(s.slug)} aria-current={s.slug === current ? "page" : undefined} className={`-mb-px inline-block whitespace-nowrap border-b-2 px-3 py-2.5 text-sm font-medium transition ${s.slug === current ? "border-[#167C80] text-[#167C80]" : "border-transparent text-[#64748B] hover:border-slate-300 hover:text-[#14283F]"}`}>{s.label}</Link>
            </li>
          ))}
        </ul>
      </nav>
      <div className="space-y-5">{children}</div>
    </div>
  );
}
