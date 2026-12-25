"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { StudentModulePermissions } from "../_lib/access";

interface NavTab {
  href: string;
  label: string;
  icon: string;
  exact?: boolean;
  visible: (perms: StudentModulePermissions) => boolean;
}

const TABS: readonly NavTab[] = [
  { href: "/admin/students", label: "Directory & Profiles", icon: "◈", exact: true, visible: () => true },
  {
    href: "/admin/students/admissions",
    label: "Admission & Intake",
    icon: "✦",
    visible: (p) => p.canVerifyIntake || p.canApproveIntake || p.canWrite,
  },
  {
    href: "/admin/students/allocations",
    label: "Class & Bulk Ops",
    icon: "⊞",
    visible: (p) => p.canRead,
  },
  {
    href: "/admin/students/promotions",
    label: "Promotions & Transfers",
    icon: "↗",
    visible: (p) => p.canPromoteRead || p.canPromoteExecute || p.canWrite,
  },
  {
    href: "/admin/students/documents",
    label: "Documents & Certificates",
    icon: "▤",
    visible: (p) => p.canManageCertificates || p.canApproveCertificates || p.canRead,
  },
  {
    href: "/admin/students/cards",
    label: "ID Cards & Print",
    icon: "▣",
    visible: (p) => p.canManageCards || p.canRead,
  },
  {
    href: "/admin/students/history",
    label: "History & Campus",
    icon: "◷",
    visible: (p) => p.canRead,
  },
];

export function StudentsSubNav({ perms }: { perms: StudentModulePermissions }) {
  const pathname = usePathname() ?? "/admin/students";
  // Support both /admin/students and /dashboard/students rewrite prefix seamlessly
  const basePrefix = pathname.startsWith("/dashboard/") ? "/dashboard" : "/admin";

  return (
    <nav className="m3-subnav" aria-label="Student Information sections">
      {TABS.filter((t) => t.visible(perms)).map((tab) => {
        const resolvedHref = tab.href.replace(/^\/admin/, basePrefix);
        const normalizedPath = pathname.replace(/^\/dashboard/, "/admin");
        const active = tab.exact
          ? normalizedPath === tab.href
          : normalizedPath === tab.href || normalizedPath.startsWith(`${tab.href}/`);
        return (
          <Link key={tab.href} href={resolvedHref} data-active={active ? "true" : "false"} className="m3-subnav-link">
            <span className="m3-subnav-icon text-xs" aria-hidden>
              {tab.icon}
            </span>
            <span>{tab.label}</span>
          </Link>
        );
      })}
    </nav>
  );
}
