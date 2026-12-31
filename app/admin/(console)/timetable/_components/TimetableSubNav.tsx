"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const TABS = [
  { href: "/admin/timetable", label: "Overview & Bell Schedules", icon: "◈" },
  { href: "/admin/timetable/builder", label: "Timetable Builder", icon: "▦" },
  { href: "/admin/timetable/substitutions", label: "Substitutions & Self-Service", icon: "⇄" },
  { href: "/admin/timetable/workload", label: "Workload & Printable Reports", icon: "▤" },
] as const;

export function TimetableSubNav() {
  const pathname = usePathname() ?? "";
  return (
    <nav aria-label="Timetable sections" className="tt-subnav tt-no-print">
      {TABS.map((tab) => {
        const active =
          tab.href === "/admin/timetable"
            ? pathname === "/admin/timetable" || pathname === "/dashboard/timetable"
            : pathname.endsWith(tab.href.replace("/admin", ""));
        return (
          <Link
            key={tab.href}
            href={tab.href}
            data-active={active ? "true" : "false"}
            className="tt-subnav-link"
          >
            <span aria-hidden>{tab.icon}</span>
            <span>{tab.label}</span>
          </Link>
        );
      })}
    </nav>
  );
}
