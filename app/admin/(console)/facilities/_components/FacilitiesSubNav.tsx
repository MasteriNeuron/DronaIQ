"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  BarChart3,
  Building2,
  CalendarCheck2,
  ClipboardList,
  LayoutDashboard,
  Siren,
  Wallet,
  Wrench,
} from "lucide-react";

const ITEMS = [
  { href: "/admin/facilities", label: "Overview", icon: LayoutDashboard, exact: true },
  { href: "/admin/facilities/directory", label: "Directory & Assets", icon: Building2, exact: false },
  { href: "/admin/facilities/requests", label: "Requests", icon: ClipboardList, exact: false },
  { href: "/admin/facilities/work-orders", label: "Work Orders", icon: Wrench, exact: false },
  { href: "/admin/facilities/preventive", label: "Preventive & Inspections", icon: CalendarCheck2, exact: false },
  { href: "/admin/facilities/emergencies", label: "Emergency & Downtime", icon: Siren, exact: false },
  { href: "/admin/facilities/costs", label: "Parts, Vendors & Costs", icon: Wallet, exact: false },
  { href: "/admin/facilities/reports", label: "Reports, Audit & Setup", icon: BarChart3, exact: false },
] as const;

export function FacilitiesSubNav() {
  const pathname = usePathname() ?? "";

  return (
    <nav className="fac-subnav" aria-label="Facilities and Maintenance sections">
      {ITEMS.map((item) => {
        const Icon = item.icon;
        const active = item.exact
          ? pathname === item.href || pathname === item.href.replace(/^\/admin/, "/dashboard")
          : pathname.startsWith(item.href) || pathname.startsWith(item.href.replace(/^\/admin/, "/dashboard"));
        return (
          <Link
            key={item.href}
            href={item.href}
            className="fac-subnav-link"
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
