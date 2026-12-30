"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  BarChart3,
  ClipboardList,
  FileEdit,
  Globe,
  Images,
  Palette,
  Send,
} from "lucide-react";

const TABS = [
  { href: "/dashboard/website/content", match: "/website/content", label: "Content", Icon: FileEdit },
  { href: "/dashboard/website/design", match: "/website/design", label: "Design", Icon: Palette },
  { href: "/dashboard/website/publishing", match: "/website/publishing", label: "Publishing", Icon: Send },
  { href: "/dashboard/website/assets", match: "/website/assets", label: "Assets & Cutover", Icon: Images },
  { href: "/dashboard/website/forms", match: "/website/forms", label: "Forms & Enquiries", Icon: ClipboardList },
  { href: "/dashboard/website/domains", match: "/website/domains", label: "Domains", Icon: Globe },
  { href: "/dashboard/website/analytics", match: "/website/analytics", label: "Analytics", Icon: BarChart3 },
] as const;

export function WebsiteSubNav() {
  const pathname = usePathname() ?? "";
  return (
    <nav
      aria-label="Website Studio navigation"
      className="m1-glass-nav m1-scrollbar sticky top-3 z-20 mb-6 overflow-x-auto rounded-2xl p-1.5"
    >
      <ul className="flex min-w-max items-center gap-1">
        {TABS.map(({ href, match, label, Icon }) => {
          const active = pathname.endsWith(match) || pathname.includes(`${match}/`);
          return (
            <li key={href}>
              <Link
                href={href}
                aria-current={active ? "page" : undefined}
                className={`group inline-flex items-center gap-2 rounded-xl px-3.5 py-2 text-sm font-medium transition-all ${
                  active
                    ? "bg-adm-navy text-white shadow-[0_2px_8px_rgba(10,33,66,0.22)]"
                    : "text-slate-600 hover:bg-white/90 hover:text-adm-navy"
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
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
