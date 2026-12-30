"use client";

import React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";

const SG_LINKS = [
  { href: "/admin/safeguarding", label: "Restricted Case Queue", exact: true },
  { href: "/admin/safeguarding/break-glass", label: "Break-Glass & Review" },
  { href: "/admin/safeguarding/reports", label: "Reports, Audit & Options" },
];

export function SafeguardingSubNav() {
  const pathname = usePathname() || "";
  return (
    <div>
      <div className="sg-lock-strip">
        <div>
          <div className="sg-lock-title">Restricted Safeguarding Workspace · Confidential</div>
          <div className="sg-lock-sub">
            Isolated from general student support, M19/M20 portals, M26 reports, and M38 helpdesk. Every read and decision is recorded in the immutable safeguarding audit trail.
          </div>
        </div>
        <Link href="/portal/safeguarding/report" className="sg-btn sg-btn-gold sg-btn-sm">
          Confidential Intake Form
        </Link>
      </div>
      <nav className="sg-subnav" aria-label="Restricted Safeguarding Navigation">
        <div className="sg-subnav-links">
          {SG_LINKS.map((item) => {
            const active = item.exact
              ? pathname === item.href || pathname.startsWith("/admin/safeguarding/cases/")
              : pathname === item.href || pathname.startsWith(`${item.href}/`);
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`sg-subnav-link ${active ? "sg-subnav-link-active" : ""}`}
              >
                {item.label}
              </Link>
            );
          })}
        </div>
      </nav>
    </div>
  );
}
