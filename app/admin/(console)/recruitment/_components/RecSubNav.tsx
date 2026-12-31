"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const TABS = [
  { href: "/admin/recruitment", label: "Dashboard", exact: true },
  { href: "/admin/recruitment/vacancies", label: "Vacancies & Plans", exact: false },
  { href: "/admin/recruitment/candidates", label: "Pipeline & Candidates", exact: false },
  { href: "/admin/recruitment/interviews", label: "Interviews & Assessments", exact: false },
  { href: "/admin/recruitment/offers-handoff", label: "Offers, BGV & M13 Handoff", exact: false },
  { href: "/admin/recruitment/reports", label: "Reports & Settings", exact: false },
] as const;

export function RecSubNav() {
  const pathname = usePathname();
  return (
    <nav aria-label="Recruitment workspace navigation" className="rec-subnav rec-no-print">
      {TABS.map((tab) => {
        const active = tab.exact
          ? pathname === tab.href
          : pathname === tab.href || pathname.startsWith(`${tab.href}/`);
        return (
          <Link
            key={tab.href}
            href={tab.href}
            aria-current={active ? "page" : undefined}
            className={`rec-subnav-link ${active ? "rec-subnav-link-active" : ""}`}
          >
            {tab.label}
          </Link>
        );
      })}
    </nav>
  );
}
