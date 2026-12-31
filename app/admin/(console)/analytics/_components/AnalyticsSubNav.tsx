"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const TABS = [
  { href: "/admin/analytics", label: "Dashboard & MIS" },
  { href: "/admin/analytics/explorer", label: "Report Explorer" },
  { href: "/admin/analytics/saved", label: "Saved Reports" },
  { href: "/admin/analytics/schedules", label: "Schedules" },
  { href: "/admin/analytics/runs", label: "Runs & Audit" },
];

export function AnalyticsSubNav() {
  const pathname = usePathname();
  return (
    <nav className="an-subnav" aria-label="Analytics and Reporting navigation">
      {TABS.map((t) => {
        const active =
          t.href === "/admin/analytics"
            ? pathname === "/admin/analytics"
            : pathname.startsWith(t.href);
        return (
          <Link
            key={t.href}
            href={t.href}
            className={active ? "an-tab an-tab-active" : "an-tab"}
            aria-current={active ? "page" : undefined}
          >
            {t.label}
          </Link>
        );
      })}
    </nav>
  );
}
