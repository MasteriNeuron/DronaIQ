"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Award,
  Building2,
  FileText,
  Inbox,
  LayoutDashboard,
} from "lucide-react";

const TABS = [
  { href: "/admin/admissions/crm", label: "Overview", icon: LayoutDashboard, exact: true },
  { href: "/admin/admissions/leads", label: "Enquiries & Leads", icon: Inbox, exact: false },
  { href: "/admin/admissions/applications", label: "Applications & Docs", icon: FileText, exact: false },
  { href: "/admin/admissions/assessments", label: "Assessments & Merit", icon: Award, exact: false },
  { href: "/admin/admissions/seats", label: "Seats, Offers & Onboarding", icon: Building2, exact: false },
] as const;

export function AdmissionsSubNav() {
  const pathname = usePathname() ?? "";
  return (
    <nav
      aria-label="Admissions CRM navigation"
      className="m2-glass-nav m2-scrollbar sticky top-3 z-20 mb-6 flex items-center gap-1 overflow-x-auto rounded-2xl p-1.5"
    >
      {TABS.map((t) => {
        const active = t.exact ? pathname === t.href : pathname.startsWith(t.href);
        const Icon = t.icon;
        return (
          <Link
            key={t.href}
            href={t.href}
            aria-current={active ? "page" : undefined}
            className={`inline-flex shrink-0 items-center gap-2 rounded-xl px-3.5 py-2 text-sm font-medium transition-all ${
              active
                ? "bg-adm-navy text-white shadow-[0_2px_8px_rgba(10,33,66,0.22)]"
                : "text-slate-600 hover:bg-white/80 hover:text-adm-navy"
            }`}
          >
            <Icon className={`h-4 w-4 ${active ? "text-adm-gold" : "text-slate-400"}`} aria-hidden />
            <span>{t.label}</span>
          </Link>
        );
      })}
    </nav>
  );
}
