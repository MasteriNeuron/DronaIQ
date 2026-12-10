"use client";

import { ArrowRightLeft, Gauge, Globe, IndianRupee, LayoutDashboard, Plug, ReceiptIndianRupee, ShieldCheck, UserPlus, Users, type LucideIcon } from "lucide-react";
import { DronaDock, type DockItem } from "@/components/nav/DronaDock";

/** Short phone labels and icons for the console pages (the sidebar keeps the full names). */
const ICONS: Record<string, { short: string; Icon: LucideIcon }> = {
  "/dashboard": { short: "Home", Icon: LayoutDashboard },
  "/dashboard/people": { short: "People", Icon: Users },
  "/dashboard/fees": { short: "Fees", Icon: IndianRupee },
  "/dashboard/admissions": { short: "Admissions", Icon: UserPlus },
  "/dashboard/compliance": { short: "Compliance", Icon: ShieldCheck },
  "/dashboard/billing": { short: "Billing", Icon: ReceiptIndianRupee },
  "/dashboard/integrations": { short: "Integrations", Icon: Plug },
};

/**
 * The school console on a phone: the same DronaIQ dock as the role portals. The first four pages this role can open are the tabs; the rest,
 * the link to the role's portal, help and sign out are under More. Locked pages (a module not switched on) stay in More with a lock.
 */
export function ConsoleDock({ items, portal, website, tenantName, roleLabel }: {
  items: { href: string; label: string; locked: boolean }[];
  portal: { href: string; label: string } | null;
  website?: string;
  tenantName: string;
  roleLabel: string;
}) {
  const open = items.filter((i) => !i.locked);
  const tabs: DockItem[] = open.slice(0, 4).map((i) => ({ href: i.href, label: ICONS[i.href]?.short ?? i.label, Icon: ICONS[i.href]?.Icon ?? Gauge }));
  const inTabs = new Set(tabs.map((t) => t.href));
  const icon = (href: string) => {
    const I = ICONS[href]?.Icon ?? Gauge;
    return <I size={18} aria-hidden="true" />;
  };
  const groups = [
    { title: "School console", items: items.filter((i) => !inTabs.has(i.href)).map((i) => ({ href: i.href, label: i.label, icon: icon(i.href), locked: i.locked })) },
    { title: "Switch workspace", items: [
      ...(website ? [{ href: website, label: "View your website", icon: <Globe size={18} aria-hidden="true" /> }] : []),
      ...(portal ? [{ href: portal.href, label: portal.label, icon: <ArrowRightLeft size={18} aria-hidden="true" /> }] : []),
    ] },
  ];
  return <DronaDock items={tabs} home="/dashboard" groups={groups} title={tenantName} badge={roleLabel} />;
}
