"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const NAV_ITEMS = [
  { href: "/admin/hostel", label: "Dashboard", exact: true },
  { href: "/admin/hostel/structure", label: "Structure & Staff" },
  { href: "/admin/hostel/applications", label: "Applications & Waitlist" },
  { href: "/admin/hostel/allocations", label: "Allocations & Transfers" },
  { href: "/admin/hostel/leave", label: "Leave & Pass" },
  { href: "/admin/hostel/attendance", label: "Roll-Call" },
  { href: "/admin/hostel/incidents", label: "Incidents & Visitors" },
  { href: "/admin/hostel/operations", label: "Complaints & Notices" },
  { href: "/admin/hostel/reports", label: "Reports & Audit" },
] as const;

export function HostelSubNav() {
  const pathname = usePathname() ?? "/admin/hostel";

  return (
    <div className="hst-subnav-wrap">
      <nav className="hst-subnav" aria-label="Hostel & Boarding sections">
        <span className="hst-subnav-brand">
          <span className="hst-subnav-dot" aria-hidden="true" />
          Hostel &amp; Boarding
        </span>
        {NAV_ITEMS.map((item) => {
          const active = "exact" in item && item.exact
            ? pathname === item.href
            : pathname === item.href || pathname.startsWith(`${item.href}/`);
          return (
            <Link
              key={item.href}
              href={item.href}
              className="hst-nav-link"
              aria-current={active ? "page" : undefined}
            >
              {item.label}
            </Link>
          );
        })}
      </nav>
    </div>
  );
}
