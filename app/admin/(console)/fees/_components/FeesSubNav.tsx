"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const TABS = [
  { href: "/admin/fees", label: "Fee Recovery & Tally" },
  { href: "/admin/fees/collections", label: "Cashier & Collections" },
  { href: "/admin/fees/structures", label: "Structures & Demands" },
  { href: "/admin/fees/governance", label: "Concessions & Reconciliation" },
  { href: "/admin/fees/statement", label: "Student & Parent Statement" },
];

export function FeesSubNav() {
  const pathname = usePathname();
  return (
    <nav aria-label="Fees & Collections navigation" className="fee-subnav fee-no-print">
      {TABS.map((tab) => {
        const active =
          tab.href === "/admin/fees"
            ? pathname === "/admin/fees"
            : pathname.startsWith(tab.href);
        return (
          <Link
            key={tab.href}
            href={tab.href}
            className={`fee-subnav-link ${active ? "fee-subnav-link-active" : ""}`}
          >
            {tab.label}
          </Link>
        );
      })}
    </nav>
  );
}
