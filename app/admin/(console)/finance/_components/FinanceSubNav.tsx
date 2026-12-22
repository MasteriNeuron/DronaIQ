"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const TABS = [
  { href: "/admin/finance", label: "Executive Overview" },
  { href: "/admin/finance/journals", label: "Journals, Vouchers & Ledger" },
  { href: "/admin/finance/accounts", label: "Chart of Accounts & Periods" },
  { href: "/admin/finance/statements", label: "Statements & Consolidation" },
  { href: "/admin/finance/treasury", label: "Budgets, Bank & Risk" },
];

export function FinanceSubNav() {
  const pathname = usePathname();
  return (
    <nav aria-label="Finance & Accounting navigation" className="fin-subnav fin-no-print">
      {TABS.map((tab) => {
        const active =
          tab.href === "/admin/finance"
            ? pathname === "/admin/finance"
            : pathname.startsWith(tab.href);
        return (
          <Link
            key={tab.href}
            href={tab.href}
            className={`fin-subnav-link ${active ? "fin-subnav-link-active" : ""}`}
          >
            {tab.label}
          </Link>
        );
      })}
    </nav>
  );
}
