"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const NAV_ITEMS = [
  { href: "/admin/workflows", label: "Dashboard", exact: true },
  { href: "/admin/workflows/builder", label: "Builder", exact: false },
  { href: "/admin/workflows/governance", label: "Governance", exact: false },
  { href: "/admin/workflows/approvals", label: "Approvals", exact: false },
  { href: "/admin/workflows/tasks", label: "Tasks", exact: false },
  { href: "/admin/workflows/executions", label: "Executions", exact: false },
  { href: "/admin/workflows/dead-letters", label: "Dead Letters", exact: false },
  { href: "/admin/workflows/reports", label: "Reports & Audit", exact: false },
] as const;

export default function WorkflowSubNav() {
  const pathname = usePathname() || "/admin/workflows";

  return (
    <nav className="wf-subnav wf-no-print" aria-label="Workflow Governance Navigation">
      <span className="wf-subnav-brand">
        <span className="wf-subnav-dot" aria-hidden />
        Workflow Governance
      </span>
      {NAV_ITEMS.map((item) => {
        const active = item.exact
          ? pathname === item.href || pathname === `${item.href}/`
          : pathname.startsWith(item.href);
        return (
          <Link key={item.href} href={item.href} className="wf-subnav-link" data-active={active}>
            {item.label}
          </Link>
        );
      })}
    </nav>
  );
}
