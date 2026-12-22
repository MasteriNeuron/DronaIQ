"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const TABS = [
  { href: "/admin/attendance", label: "Daily Pulse & Overview", icon: "◈" },
  { href: "/admin/attendance/roll-call", label: "Roll-Call & Corrections", icon: "✓" },
  { href: "/admin/attendance/reports", label: "Chronic, Staff & Registers", icon: "▤" },
  { href: "/admin/attendance/calendar", label: "Family / Personal Calendar", icon: "▦" },
] as const;

export function AttendanceSubNav() {
  const pathname = usePathname() ?? "";
  return (
    <nav aria-label="Attendance sections" className="att-subnav att-no-print">
      {TABS.map((tab) => {
        const active =
          tab.href === "/admin/attendance"
            ? pathname === "/admin/attendance" || pathname === "/dashboard/attendance"
            : pathname.endsWith(tab.href.replace("/admin", ""));
        return (
          <Link
            key={tab.href}
            href={tab.href}
            data-active={active ? "true" : "false"}
            className="att-subnav-link"
          >
            <span aria-hidden>{tab.icon}</span>
            <span>{tab.label}</span>
          </Link>
        );
      })}
    </nav>
  );
}
