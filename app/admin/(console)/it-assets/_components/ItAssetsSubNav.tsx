"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { deriveItCapabilities, itApi, type ItCapabilities } from "../_lib/api";

interface NavItem {
  href: string;
  label: string;
  visible: (c: ItCapabilities) => boolean;
}

const NAV_ITEMS: NavItem[] = [
  { href: "/admin/it-assets", label: "IT Dashboard", visible: () => true },
  { href: "/admin/it-assets/directory", label: "Asset Directory", visible: () => true },
  { href: "/admin/it-assets/assignments", label: "Assignments & Transfers", visible: () => true },
  {
    href: "/admin/it-assets/classrooms",
    label: "Classrooms & Labs",
    visible: (c) => c.hasAnyDuty,
  },
  { href: "/admin/it-assets/repairs", label: "Repairs & Service", visible: () => true },
  {
    href: "/admin/it-assets/warranty",
    label: "Warranty & AMC",
    visible: (c) => c.canViewContracts || c.hasAnyDuty,
  },
  {
    href: "/admin/it-assets/software",
    label: "Software & Licences",
    visible: (c) => c.canViewSoftware,
  },
  {
    href: "/admin/it-assets/security",
    label: "Security & Compliance",
    visible: (c) => c.canViewSecurity,
  },
  {
    href: "/admin/it-assets/audits",
    label: "Asset Audits",
    visible: (c) => c.hasAnyDuty,
  },
  {
    href: "/admin/it-assets/reports",
    label: "Reports & Governance",
    visible: () => true,
  },
];

export function ItAssetsSubNav() {
  const pathname = usePathname();
  const [caps, setCaps] = useState<ItCapabilities>(() => deriveItCapabilities([]));

  useEffect(() => {
    let active = true;
    const t = window.setTimeout(() => {
      void itApi
        .myDuties()
        .then((duties) => {
          if (active) setCaps(deriveItCapabilities(duties));
        })
        .catch(() => {
          // Staff without IT duties still retain self-service access; keep default empty duties.
        });
    }, 0);
    return () => {
      active = false;
      window.clearTimeout(t);
    };
  }, []);

  const visibleItems = NAV_ITEMS.filter((item) => item.visible(caps));

  return (
    <nav className="itm-subnav" aria-label="IT Assets & Classroom Devices Navigation">
      {visibleItems.map((item) => {
        const isActive =
          item.href === "/admin/it-assets"
            ? pathname === item.href
            : pathname === item.href || pathname.startsWith(`${item.href}/`);
        return (
          <Link
            key={item.href}
            href={item.href}
            className={`itm-subnav-link ${isActive ? "itm-subnav-link-active" : ""}`}
          >
            {item.label}
          </Link>
        );
      })}
    </nav>
  );
}
