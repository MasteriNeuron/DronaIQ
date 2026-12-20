"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { AREA_BASE, AREA_TITLE, SECTIONS, hrefFor, type Area } from "./nav";

/** Title, one-line purpose and the section tabs. The tabs scroll sideways on a phone; the current one is marked for screen readers. */
export function ModuleFrame({ area, current, children }: { area: Area; current: string; children: ReactNode }) {
  const path = usePathname();
  const def = SECTIONS[area].find((s) => s.slug === current) ?? SECTIONS[area][0]!;
  return (
    <div className="mx-auto w-full max-w-7xl space-y-5">
      <header>
        <p className="text-xs font-semibold uppercase tracking-wide text-[#167C80]">{AREA_TITLE[area]}</p>
        <h1 className="mt-0.5 text-xl font-semibold text-[#14283F] sm:text-2xl">{def.label}</h1>
        <p className="mt-1 text-sm text-[#64748B]">{def.blurb}</p>
      </header>
      <nav aria-label={`${AREA_TITLE[area]} sections`} className="-mx-1 overflow-x-auto px-1">
        <ul className="flex min-w-max gap-1 border-b border-[#E2E8F0]">
          {SECTIONS[area].map((s) => {
            const href = hrefFor(area, s.slug), active = s.slug === current || (path === href);
            return (
              <li key={s.slug || "home"}>
                <Link href={href} aria-current={active ? "page" : undefined} className={`-mb-px inline-block whitespace-nowrap border-b-2 px-3 py-2.5 text-sm font-medium transition ${active ? "border-[#167C80] text-[#167C80]" : "border-transparent text-[#64748B] hover:border-slate-300 hover:text-[#14283F]"}`}>{s.label}</Link>
              </li>
            );
          })}
          {area !== "inventory" ? <li className="ml-auto self-center pl-4"><Link href={AREA_BASE.inventory} className="text-xs text-[#64748B] hover:text-[#167C80]">Inventory</Link></li> : null}
        </ul>
      </nav>
      <div className="space-y-5">{children}</div>
    </div>
  );
}
