"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const TABS = [
  { href: "/dashboard/website/content", match: "/website/content", label: "Content" },
  { href: "/dashboard/website/design", match: "/website/design", label: "Design" },
  { href: "/dashboard/website/publishing", match: "/website/publishing", label: "Publishing" },
  { href: "/dashboard/website/assets", match: "/website/assets", label: "Assets & Cutover" },
  { href: "/dashboard/website/forms", match: "/website/forms", label: "Forms & Enquiries" },
  { href: "/dashboard/website/domains", match: "/website/domains", label: "Domains" },
  { href: "/dashboard/website/analytics", match: "/website/analytics", label: "Analytics" },
] as const;

export function WebsiteSubNav() {
  const pathname = usePathname() ?? "";
  return (
    <nav
      aria-label="Website management sections"
      className="mb-6 -mx-4 overflow-x-auto border-b border-adm-line bg-white/80 px-4 backdrop-blur sm:mx-0 sm:rounded-xl sm:border sm:px-2 sm:py-1.5"
    >
      <ul className="flex min-w-max items-center gap-1">
        {TABS.map((t) => {
          const active = pathname.endsWith(t.match) || pathname.includes(`${t.match}/`);
          return (
            <li key={t.href}>
              <Link
                href={t.href}
                aria-current={active ? "page" : undefined}
                className={`inline-flex items-center rounded-lg px-3 py-2 text-sm font-medium transition-colors ${
                  active
                    ? "bg-adm-navy text-white shadow-sm"
                    : "text-adm-mute hover:bg-adm-canvas hover:text-adm-navy"
                }`}
              >
                {t.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
