"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const TABS = [
  { href: "/admin/integrations/hub", label: "Health & Catalogue" },
  { href: "/admin/integrations/connections", label: "Connections & Credentials" },
  { href: "/admin/integrations/webhooks", label: "Webhooks & Deliveries" },
  { href: "/admin/integrations/sync", label: "Sync & Mappings" },
  { href: "/admin/integrations/events", label: "Incidents & Audit" },
];

export function IntegrationsSubNav() {
  const pathname = usePathname();
  return (
    <nav className="int-subnav" aria-label="Integrations navigation">
      {TABS.map((t) => {
        const active =
          t.href === "/admin/integrations/hub"
            ? pathname.endsWith("/integrations/hub")
            : pathname.startsWith(t.href);
        return (
          <Link
            key={t.href}
            href={t.href}
            className={active ? "int-tab int-tab-active" : "int-tab"}
            aria-current={active ? "page" : undefined}
          >
            {t.label}
          </Link>
        );
      })}
    </nav>
  );
}
