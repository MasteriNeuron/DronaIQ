"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Activity,
  FileHeart,
  HeartHandshake,
  ShieldCheck,
  Siren,
  Stethoscope,
} from "lucide-react";

const NAV_ITEMS = [
  { href: "/admin/medical", label: "Overview", icon: Activity, exact: true },
  { href: "/admin/medical/students", label: "Student Profiles", icon: FileHeart, exact: false },
  { href: "/admin/medical/clinic", label: "Clinic & Inventory", icon: Stethoscope, exact: false },
  { href: "/admin/medical/emergency", label: "Emergency & Incidents", icon: Siren, exact: false },
  { href: "/admin/medical/welfare", label: "Counselling & Welfare", icon: HeartHandshake, exact: false },
  { href: "/admin/medical/governance", label: "Governance & Audit", icon: ShieldCheck, exact: false },
] as const;

export function MedicalSubNav() {
  const pathname = usePathname() ?? "";

  return (
    <nav className="med-subnav" aria-label="Medical and Student Welfare sections">
      {NAV_ITEMS.map((item) => {
        const Icon = item.icon;
        const active = item.exact
          ? pathname === item.href || pathname === item.href.replace(/^\/admin/, "/dashboard")
          : pathname.startsWith(item.href) || pathname.startsWith(item.href.replace(/^\/admin/, "/dashboard"));
        return (
          <Link
            key={item.href}
            href={item.href}
            className="med-subnav-link"
            data-active={active ? "true" : "false"}
            aria-current={active ? "page" : undefined}
          >
            <Icon size={16} aria-hidden />
            <span>{item.label}</span>
          </Link>
        );
      })}
    </nav>
  );
}
