"use client";

import React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";

const LINKS = [
  { href: "/admin/student-support", label: "Dashboard", exact: true },
  { href: "/admin/student-support/profiles", label: "Support Profiles" },
  { href: "/admin/student-support/plans", label: "Support Plans" },
  { href: "/admin/student-support/accommodations", label: "Accommodations" },
  { href: "/admin/student-support/referrals", label: "Referrals & Tasks" },
  { href: "/admin/student-support/governance", label: "Duties & Options" },
  { href: "/admin/student-support/reports", label: "Reports & Audit" },
];

export function SupportSubNav() {
  const pathname = usePathname() || "";
  return (
    <nav className="sup-subnav" aria-label="Student Support Navigation">
      <div className="sup-subnav-links">
        {LINKS.map((item) => {
          const active = item.exact
            ? pathname === item.href
            : pathname === item.href || pathname.startsWith(`${item.href}/`);
          return (
            <Link
              key={item.href}
              href={item.href}
              className={`sup-subnav-link ${active ? "sup-subnav-link-active" : ""}`}
            >
              {item.label}
            </Link>
          );
        })}
      </div>
      <div className="sup-subnav-utility">
        <Link href="/portal/student-support" className="sup-btn sup-btn-outline sup-btn-sm">
          Guardian Portal
        </Link>
        <Link href="/portal/safeguarding/report" className="sup-btn sup-btn-gold sup-btn-sm">
          Raise Safeguarding Concern
        </Link>
      </div>
    </nav>
  );
}
