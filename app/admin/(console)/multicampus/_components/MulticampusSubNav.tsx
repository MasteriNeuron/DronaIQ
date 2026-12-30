"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  BarChart3,
  Building2,
  GitPullRequest,
  Landmark,
  LayoutDashboard,
  MapPin,
} from "lucide-react";

const NAV_ITEMS = [
  { href: "/admin/multicampus", label: "Overview", icon: LayoutDashboard, exact: true },
  { href: "/admin/multicampus/campuses", label: "Campuses", icon: Building2, exact: false },
  { href: "/admin/multicampus/scopes", label: "Scopes & Placements", icon: MapPin, exact: false },
  { href: "/admin/multicampus/governance", label: "Change Requests", icon: GitPullRequest, exact: false },
  { href: "/admin/multicampus/trust", label: "Trust & Grants", icon: Landmark, exact: false },
  { href: "/admin/multicampus/reports", label: "Reports & Audit", icon: BarChart3, exact: false },
] as const;

export function MulticampusSubNav() {
  const pathname = usePathname();
  return (
    <nav className="mc-subnav" aria-label="Multi-Campus and Trust sections">
      {NAV_ITEMS.map((item) => {
        const active = item.exact
          ? pathname === item.href
          : pathname === item.href || pathname.startsWith(`${item.href}/`);
        const Icon = item.icon;
        return (
          <Link
            key={item.href}
            href={item.href}
            className="mc-subnav-link"
            data-active={active ? "true" : "false"}
            aria-current={active ? "page" : undefined}
          >
            <Icon size={15} aria-hidden />
            <span>{item.label}</span>
          </Link>
        );
      })}
    </nav>
  );
}
