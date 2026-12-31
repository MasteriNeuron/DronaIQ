"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const TABS = [
  { href: "/admin/hr", label: "Workforce Overview" },
  { href: "/admin/hr/employees", label: "Directory & Profiles" },
  { href: "/admin/hr/attendance-leave", label: "Attendance & Leave" },
  { href: "/admin/hr/payroll", label: "Payroll & Payslips" },
  { href: "/admin/hr/benefits-exit", label: "Loans, Claims & F&F" },
  { href: "/admin/hr/self-service", label: "Self-Service" },
];

export function HrSubNav() {
  const pathname = usePathname();

  return (
    <nav className="hr-subnav hr-no-print" aria-label="HR and Payroll navigation">
      {TABS.map((tab) => {
        const active =
          tab.href === "/admin/hr"
            ? pathname === "/admin/hr"
            : pathname === tab.href || pathname.startsWith(`${tab.href}/`);
        return (
          <Link
            key={tab.href}
            href={tab.href}
            className={`hr-subnav-link ${active ? "hr-subnav-link-active" : ""}`}
          >
            {tab.label}
          </Link>
        );
      })}
    </nav>
  );
}
