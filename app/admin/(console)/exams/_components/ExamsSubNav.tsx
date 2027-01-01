"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const TABS = [
  { href: "/admin/exams", label: "Overview & Schedule", icon: "◈" },
  { href: "/admin/exams/operations", label: "Venues, Seating & Admit Cards", icon: "▦" },
  { href: "/admin/exams/question-bank", label: "Question Bank & Papers", icon: "✎" },
  { href: "/admin/exams/evaluation", label: "Marks & Results Handoff", icon: "✓" },
  { href: "/admin/exams/portal", label: "Published Timetable & Duties", icon: "▤" },
] as const;

export function ExamsSubNav() {
  const pathname = usePathname() ?? "";
  return (
    <nav aria-label="Examinations sections" className="ex-subnav ex-no-print">
      {TABS.map((tab) => {
        const active =
          tab.href === "/admin/exams"
            ? pathname === "/admin/exams" || pathname === "/dashboard/exams"
            : pathname.endsWith(tab.href.replace("/admin", ""));
        return (
          <Link
            key={tab.href}
            href={tab.href}
            data-active={active ? "true" : "false"}
            className="ex-subnav-link"
          >
            <span aria-hidden>{tab.icon}</span>
            <span>{tab.label}</span>
          </Link>
        );
      })}
    </nav>
  );
}
