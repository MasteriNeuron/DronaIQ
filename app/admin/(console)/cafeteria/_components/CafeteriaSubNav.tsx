"use client";

import React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";

const NAV_ITEMS = [
  { href: "/admin/cafeteria", label: "Dashboard" },
  { href: "/admin/cafeteria/setup", label: "Setup" },
  { href: "/admin/cafeteria/menus", label: "Catalogue & Menus" },
  { href: "/admin/cafeteria/kitchen", label: "Recipes & Kitchen" },
  { href: "/admin/cafeteria/meal-plans", label: "Meal Plans" },
  { href: "/admin/cafeteria/issuance", label: "Meal Issuance" },
  { href: "/admin/cafeteria/pos", label: "POS & Cashier" },
  { href: "/admin/cafeteria/orders", label: "Orders & Shifts" },
  { href: "/admin/cafeteria/inventory", label: "Inventory" },
  { href: "/admin/cafeteria/reports", label: "Reports & Audit" },
] as const;

export function CafeteriaSubNav() {
  const pathname = usePathname() || "/admin/cafeteria";

  return (
    <header className="caf-subnav-wrap caf-no-print">
      <div className="caf-subnav-inner">
        <div className="caf-subnav-brand">
          <div className="caf-brand-title">
            <span>DronaIQ Cafeteria, Mess &amp; POS</span>
            <span className="caf-brand-pill">Module 32</span>
          </div>
          <div className="text-xs text-white/75">
            IST Operations · Server-Authoritative RBAC &amp; Separation of Duties
          </div>
        </div>

        <nav className="caf-subnav-tabs" aria-label="Cafeteria module navigation">
          {NAV_ITEMS.map((item) => {
            const active =
              item.href === "/admin/cafeteria"
                ? pathname === "/admin/cafeteria"
                : pathname === item.href || pathname.startsWith(`${item.href}/`);
            return (
              <Link
                key={item.href}
                href={item.href}
                className="caf-subnav-link"
                data-active={active ? "true" : "false"}
              >
                {item.label}
              </Link>
            );
          })}
        </nav>
      </div>
    </header>
  );
}
