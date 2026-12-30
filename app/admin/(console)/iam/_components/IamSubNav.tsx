"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  ClipboardCheck,
  FileCheck2,
  KeyRound,
  LayoutDashboard,
  ShieldCheck,
  Users,
} from "lucide-react";

const NAV_ITEMS = [
  { href: "/admin/iam", label: "Overview", icon: LayoutDashboard, exact: true },
  { href: "/admin/iam/members", label: "Identity Directory", icon: Users, exact: false },
  { href: "/admin/iam/roles", label: "Roles & Grants", icon: KeyRound, exact: false },
  { href: "/admin/iam/requests", label: "Access Requests", icon: FileCheck2, exact: false },
  { href: "/admin/iam/reviews", label: "Access Reviews", icon: ClipboardCheck, exact: false },
  { href: "/admin/iam/security", label: "Policy, MFA & Audit", icon: ShieldCheck, exact: false },
] as const;

export function IamSubNav() {
  const pathname = usePathname();
  return (
    <nav className="iam-subnav" aria-label="Identity and Access Management sections">
      {NAV_ITEMS.map((item) => {
        const active = item.exact
          ? pathname === item.href
          : pathname === item.href || pathname.startsWith(`${item.href}/`);
        const Icon = item.icon;
        return (
          <Link
            key={item.href}
            href={item.href}
            className="iam-subnav-link"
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
