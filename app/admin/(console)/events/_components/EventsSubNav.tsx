"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  BarChart3,
  Calendar,
  ClipboardCheck,
  Compass,
  LayoutDashboard,
  SlidersHorizontal,
  Trophy,
} from "lucide-react";

const NAV_ITEMS = [
  { href: "/admin/events", label: "Dashboard", icon: LayoutDashboard, exact: true },
  { href: "/admin/events/calendar", label: "Calendar", icon: Calendar, exact: false },
  { href: "/admin/events/manage", label: "Event Manager", icon: SlidersHorizontal, exact: false },
  { href: "/admin/events/registrations", label: "Registrations", icon: ClipboardCheck, exact: false },
  { href: "/admin/events/activities", label: "Clubs & Houses", icon: Trophy, exact: false },
  { href: "/admin/events/coordination", label: "Coordination", icon: Compass, exact: false },
  { href: "/admin/events/reports", label: "Reports & Audit", icon: BarChart3, exact: false },
] as const;

export default function EventsSubNav() {
  const pathname = usePathname() || "/admin/events";

  return (
    <nav className="ev-subnav" aria-label="Events and Activities sections">
      {NAV_ITEMS.map(({ href, label, icon: Icon, exact }) => {
        const active = exact ? pathname === href : pathname.startsWith(href);
        return (
          <Link
            key={href}
            href={href}
            className="ev-subnav-link"
            data-active={active ? "true" : "false"}
            aria-current={active ? "page" : undefined}
          >
            <Icon size={15} aria-hidden />
            <span>{label}</span>
          </Link>
        );
      })}
    </nav>
  );
}
