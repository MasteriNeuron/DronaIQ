"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const NAV_ITEMS = [
  { href: "/admin/helpdesk", label: "Dashboard" },
  { href: "/admin/helpdesk/queue", label: "Ticket Queue" },
  { href: "/admin/helpdesk/services", label: "Service Catalogue" },
  { href: "/admin/helpdesk/teams", label: "Teams & Queues" },
  { href: "/admin/helpdesk/sla", label: "SLA Policies" },
  { href: "/admin/helpdesk/escalations", label: "Escalations" },
  { href: "/admin/helpdesk/approvals", label: "Approvals" },
  { href: "/admin/helpdesk/knowledge", label: "Knowledge Base" },
  { href: "/admin/helpdesk/integrations", label: "Cross-Module Refs" },
  { href: "/admin/helpdesk/reports", label: "Reports & Audit" },
];

export function HelpdeskSubNav() {
  const pathname = usePathname();
  return (
    <nav className="hdk-subnav" aria-label="Helpdesk & Service Desk Navigation">
      {NAV_ITEMS.map((item) => {
        const active =
          item.href === "/admin/helpdesk"
            ? pathname === "/admin/helpdesk"
            : pathname === item.href || pathname.startsWith(`${item.href}/`);
        return (
          <Link
            key={item.href}
            href={item.href}
            className={`hdk-subnav-link${active ? " hdk-subnav-link-active" : ""}`}
          >
            {item.label}
          </Link>
        );
      })}
      <Link href="/portal/helpdesk" className="hdk-subnav-link hdk-subnav-portal">
        Requester Portal ↗
      </Link>
    </nav>
  );
}
