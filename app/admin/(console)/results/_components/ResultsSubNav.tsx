"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const TABS = [
  { href: "/admin/results", label: "Overview & Analytics" },
  { href: "/admin/results/batches", label: "Processing & Approvals" },
  { href: "/admin/results/policies", label: "Policies & Grading" },
  { href: "/admin/results/report-cards", label: "Report Cards" },
  { href: "/admin/results/portal", label: "Student & Parent View" },
];

export function ResultsSubNav() {
  const pathname = usePathname();
  return (
    <nav aria-label="Results & Report Cards navigation" className="res-subnav res-no-print">
      {TABS.map((tab) => {
        const active =
          tab.href === "/admin/results"
            ? pathname === "/admin/results"
            : pathname.startsWith(tab.href);
        return (
          <Link
            key={tab.href}
            href={tab.href}
            className={`res-subnav-link ${active ? "res-subnav-link-active" : ""}`}
          >
            {tab.label}
          </Link>
        );
      })}
    </nav>
  );
}
