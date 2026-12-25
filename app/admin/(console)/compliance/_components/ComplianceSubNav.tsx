"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const NAV_ITEMS = [
  { href: "/admin/compliance/accreditation", label: "Dashboard" },
  { href: "/admin/compliance/frameworks", label: "Frameworks" },
  { href: "/admin/compliance/standards", label: "Standards" },
  { href: "/admin/compliance/register", label: "Compliance Register" },
  { href: "/admin/compliance/evidence", label: "Evidence" },
  { href: "/admin/compliance/assessments", label: "Assessments" },
  { href: "/admin/compliance/assessment-workspace", label: "Workspace" },
  { href: "/admin/compliance/findings", label: "Findings & CAPA" },
  { href: "/admin/compliance/risks", label: "Risks" },
  { href: "/admin/compliance/calendar", label: "Calendar" },
  { href: "/admin/compliance/responsibilities", label: "Accountability" },
  { href: "/admin/compliance/reports", label: "Reports & Audit" },
] as const;

export function ComplianceSubNav() {
  const pathname = usePathname();
  return (
    <nav className="cmp-subnav" aria-label="Accreditation and Compliance navigation">
      {NAV_ITEMS.map((item) => {
        const active =
          item.href === "/admin/compliance/accreditation"
            ? pathname.endsWith("/compliance/accreditation")
            : pathname === item.href || pathname.startsWith(`${item.href}/`);
        return (
          <Link
            key={item.href}
            href={item.href}
            className={`cmp-subnav-link ${active ? "cmp-subnav-link-active" : ""}`}
            aria-current={active ? "page" : undefined}
          >
            {item.label}
          </Link>
        );
      })}
    </nav>
  );
}
