"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  FileCheck2,
  KeyRound,
  LayoutDashboard,
  Link2,
  Scale,
  ShieldCheck,
  Users,
} from "lucide-react";

const TABS = [
  { href: "/admin/families", label: "Overview", exact: true, Icon: LayoutDashboard },
  { href: "/admin/families/profiles", label: "Guardians & Households", exact: false, Icon: Users },
  { href: "/admin/families/contact-changes", label: "Contact Changes", exact: false, Icon: KeyRound },
  { href: "/admin/families/relationships", label: "Relationships & Access", exact: false, Icon: Link2 },
  { href: "/admin/families/custody", label: "Custody & Cases", exact: false, Icon: Scale },
  { href: "/admin/families/safety", label: "Emergency & Pickup", exact: false, Icon: ShieldCheck },
  { href: "/admin/families/consent", label: "Consent & Comms", exact: false, Icon: FileCheck2 },
] as const;

export function FamilySubNav() {
  const rawPath = usePathname() || "";
  const pathname = rawPath.replace(/^\/dashboard/, "/admin");

  return (
    <nav aria-label="Parent and Guardian Management sections" className="sticky top-3 z-20 mb-6">
      <div className="m4-glass-nav m4-scrollbar flex items-center gap-1 overflow-x-auto rounded-2xl p-1.5">
        {TABS.map(({ href, label, exact, Icon }) => {
          const active = exact ? pathname === href : pathname === href || pathname.startsWith(`${href}/`);
          const targetHref = rawPath.startsWith("/dashboard") ? href.replace(/^\/admin/, "/dashboard") : href;
          return (
            <Link
              key={href}
              href={targetHref}
              aria-current={active ? "page" : undefined}
              className={`group inline-flex shrink-0 items-center gap-2 rounded-xl px-3.5 py-2 text-sm font-medium transition-all ${
                active
                  ? "bg-adm-navy text-white shadow-[0_2px_8px_rgba(10,33,66,0.22)]"
                  : "text-slate-600 hover:bg-slate-100/80 hover:text-adm-navy"
              }`}
            >
              <Icon
                className={`h-4 w-4 shrink-0 transition-colors ${
                  active ? "text-adm-gold" : "text-slate-400 group-hover:text-adm-navy"
                }`}
                aria-hidden
              />
              <span>{label}</span>
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
