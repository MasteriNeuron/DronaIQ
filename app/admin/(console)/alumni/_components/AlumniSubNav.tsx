"use client";

import React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";

const NAV_ITEMS = [
  { href: "/admin/alumni", label: "Dashboard" },
  { href: "/admin/alumni/directory", label: "Directory" },
  { href: "/admin/alumni/profiles", label: "Profiles & Verification" },
  { href: "/admin/alumni/groups", label: "Groups" },
  { href: "/admin/alumni/mentorship", label: "Mentorship" },
  { href: "/admin/alumni/engagement", label: "Volunteering & Stories" },
  { href: "/admin/alumni/events", label: "Reunions & Events" },
  { href: "/admin/alumni/campaigns", label: "Campaigns" },
  { href: "/admin/alumni/donors", label: "Donors & Contributions" },
  { href: "/admin/alumni/documents", label: "Documents & Notices" },
  { href: "/admin/alumni/reports", label: "Reports & Audit" },
] as const;

export function AlumniSubNav() {
  const pathname = usePathname() || "/admin/alumni";

  return (
    <header className="alu-subnav-wrap alu-no-print">
      <div className="alu-subnav-inner">
        <div className="alu-subnav-brand">
          <div className="alu-brand-title">
            <span>DronaIQ Alumni &amp; Advancement</span>
            <span className="alu-brand-pill">Module 33</span>
          </div>
          <div className="text-xs text-white/75">
            Privacy-First Directory · Maker-Checker Verification · Honest Fundraising Records
          </div>
        </div>

        <nav className="alu-subnav-tabs" aria-label="Alumni and advancement navigation">
          {NAV_ITEMS.map((item) => {
            const active =
              item.href === "/admin/alumni"
                ? pathname === "/admin/alumni"
                : pathname === item.href || pathname.startsWith(`${item.href}/`);
            return (
              <Link
                key={item.href}
                href={item.href}
                className="alu-subnav-link"
                data-active={active ? "true" : "false"}
              >
                {item.label}
              </Link>
            );
          })}
        </nav>
      </div>
    </header>
  );
}
