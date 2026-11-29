"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";

export interface NavLink { href: string; label: string; icon: string; locked: boolean }

export function NavLinks({ items }: { items: NavLink[] }) {
  const path = usePathname();
  return (
    <nav aria-label="Admin" className="flex gap-1 overflow-x-auto px-2 py-2 lg:flex-col lg:gap-0.5 lg:overflow-visible lg:px-3 lg:py-4">
      {items.map((n) => {
        const active = n.href === "/dashboard" ? path === "/dashboard" : path.startsWith(n.href);
        return (
          <Link key={n.href} href={n.href} aria-current={active ? "page" : undefined}
            className={`flex shrink-0 items-center gap-2 whitespace-nowrap rounded-lg border-l-4 px-3 py-2 text-sm font-medium transition-colors ${active ? "border-adm-gold bg-white/10 text-white" : "border-transparent text-slate-300 hover:bg-white/5 hover:text-white"}`}>
            <span aria-hidden className={active ? "text-adm-gold" : "text-slate-400"}>{n.icon}</span>
            <span>{n.label}</span>
            {n.locked ? <span aria-label="Available in Marketplace" title="Available in Marketplace" className="ml-auto text-xs opacity-70">🔒</span> : null}
          </Link>
        );
      })}
    </nav>
  );
}
