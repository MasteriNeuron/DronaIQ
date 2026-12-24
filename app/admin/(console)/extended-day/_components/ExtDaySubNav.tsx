"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const NAV_ITEMS = [
  { href: "/admin/extended-day", label: "Dashboard" },
  { href: "/admin/extended-day/check-in-out", label: "Check-In / Out", safety: true },
  { href: "/admin/extended-day/pickups", label: "Authorised Pickups", safety: true },
  { href: "/admin/extended-day/programmes", label: "Programmes" },
  { href: "/admin/extended-day/clubs", label: "Clubs (M24)" },
  { href: "/admin/extended-day/enrolments", label: "Enrolments" },
  { href: "/admin/extended-day/waitlist", label: "Waitlist" },
  { href: "/admin/extended-day/sessions", label: "Sessions" },
  { href: "/admin/extended-day/staff", label: "Staff & Supervision" },
  { href: "/admin/extended-day/attendance", label: "Attendance" },
  { href: "/admin/extended-day/billing", label: "Fees & Billing" },
  { href: "/admin/extended-day/reports", label: "Reports & Audit" },
  { href: "/portal/extended-day", label: "Family Portal ↗" },
];

export function ExtDaySubNav() {
  const pathname = usePathname();
  return (
    <nav className="ext-subnav" aria-label="Extended Day & Clubs navigation">
      {NAV_ITEMS.map((item) => {
        const active =
          item.href === "/admin/extended-day"
            ? pathname === item.href
            : pathname?.startsWith(item.href);
        return (
          <Link
            key={item.href}
            href={item.href}
            className={`ext-subnav-link${item.safety ? " safety" : ""}${active ? " active" : ""}`}
          >
            {item.label}
          </Link>
        );
      })}
    </nav>
  );
}
