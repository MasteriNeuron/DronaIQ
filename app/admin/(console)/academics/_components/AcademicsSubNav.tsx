"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  BookOpenCheck,
  Building2,
  CheckSquare,
  GraduationCap,
  LayoutDashboard,
  Users,
} from "lucide-react";

const TABS = [
  { href: "/admin/academics", label: "Overview", icon: LayoutDashboard, exact: true },
  { href: "/admin/academics/structure", label: "Sessions & Structure", icon: Building2, exact: false },
  { href: "/admin/academics/allocations", label: "Allocations & Load", icon: Users, exact: false },
  { href: "/admin/academics/curriculum", label: "Curriculum & Outcomes", icon: BookOpenCheck, exact: false },
  { href: "/admin/academics/progress", label: "Performance & Gaps", icon: GraduationCap, exact: false },
  { href: "/admin/academics/approvals", label: "Approvals & Reports", icon: CheckSquare, exact: false },
] as const;

export function AcademicsSubNav() {
  const pathname = usePathname();
  return (
    <nav aria-label="Academic Management sections" className="m5-subnav flex flex-wrap items-center gap-1.5 rounded-2xl p-1.5">
      {TABS.map((t) => {
        const active = t.exact
          ? pathname === t.href || pathname === "/dashboard/academics"
          : pathname.startsWith(t.href) || pathname.startsWith(t.href.replace(/^\/admin/, "/dashboard"));
        const Icon = t.icon;
        return (
          <Link
            key={t.href}
            href={t.href}
            className={`inline-flex items-center gap-2 rounded-xl px-3.5 py-2 text-xs font-semibold transition sm:text-sm ${
              active
                ? "bg-[#0B1B3B] text-white shadow-sm"
                : "text-slate-600 hover:bg-slate-100/80 hover:text-[#0B1B3B]"
            }`}
          >
            <Icon className={`h-4 w-4 ${active ? "text-[#E8C97A]" : "text-slate-400"}`} />
            {t.label}
          </Link>
        );
      })}
    </nav>
  );
}
