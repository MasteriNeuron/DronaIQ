"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const NAV_ITEMS = [
  { href: "/admin/transport", label: "Command Overview" },
  { href: "/admin/transport/routes", label: "Routes & Stops" },
  { href: "/admin/transport/fleet", label: "Vehicles & Crew" },
  { href: "/admin/transport/students", label: "Students & Clearance" },
  { href: "/admin/transport/operations", label: "Live Operations" },
  { href: "/admin/transport/reports", label: "Analytics & Reports" },
] as const;

export function TransportSubNav() {
  const pathname = usePathname() ?? "";

  const isActive = (href: string) => {
    const normalized = pathname.replace(/^\/dashboard\//, "/admin/");
    if (href === "/admin/transport") {
      return normalized === "/admin/transport" || normalized === "/admin/transport/";
    }
    return normalized.startsWith(href);
  };

  return (
    <nav className="trn-subnav" aria-label="Transport & Fleet sections">
      {NAV_ITEMS.map((item) => (
        <Link
          key={item.href}
          href={item.href}
          className="trn-subnav-link"
          data-active={isActive(item.href) ? "true" : "false"}
        >
          <span className="trn-subnav-dot" aria-hidden="true" />
          {item.label}
        </Link>
      ))}
    </nav>
  );
}
