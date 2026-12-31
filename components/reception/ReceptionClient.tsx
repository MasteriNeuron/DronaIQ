"use client";

import Link from "next/link";
import { AlertTriangle, BarChart3, CalendarDays, ClipboardCheck, GraduationCap, History, LayoutDashboard, ScrollText, ShieldBan, UserPlus, Users } from "lucide-react";
import type { ReactNode } from "react";
import { api } from "./api";
import { AppointmentsScreen, ApprovalsScreen, DashboardScreen, MyVisitorsScreen, RegisterScreen, VisitorsScreen } from "./screens/Desk";
import { AnalyticsScreen, AuditScreen, EmergencyScreen, PickupScreen, RestrictionsScreen } from "./screens/Safety";
import { Banner, useResource } from "@/components/inventory-procurement/kit";

export const DESK_SECTIONS = ["dashboard", "register", "visitors", "appointments", "approvals", "pickup", "emergency", "analytics", "restrictions", "audit"] as const;
export const HOST_SECTIONS = ["my-visitors"] as const;
export type ReceptionSection = (typeof DESK_SECTIONS)[number] | (typeof HOST_SECTIONS)[number];
export const isReceptionSection = (s: string): s is ReceptionSection => (DESK_SECTIONS as readonly string[]).includes(s) || (HOST_SECTIONS as readonly string[]).includes(s);
const PRINCIPAL_ONLY = new Set<string>(["restrictions", "audit"]);
export const isDeskRole = (role: string) => role === "super_admin" || role === "principal" || role === "admin_staff";
export const canSee = (role: string, section: string) => (section === "my-visitors" ? true : isDeskRole(role) && (!PRINCIPAL_ONLY.has(section) || role === "principal" || role === "super_admin"));

const TABS: { id: ReceptionSection; label: string; icon: ReactNode }[] = [
  { id: "dashboard", label: "Desk", icon: <LayoutDashboard className="h-4 w-4" aria-hidden="true" /> },
  { id: "register", label: "Register", icon: <UserPlus className="h-4 w-4" aria-hidden="true" /> },
  { id: "visitors", label: "History", icon: <History className="h-4 w-4" aria-hidden="true" /> },
  { id: "appointments", label: "Appointments", icon: <CalendarDays className="h-4 w-4" aria-hidden="true" /> },
  { id: "approvals", label: "Approvals", icon: <ClipboardCheck className="h-4 w-4" aria-hidden="true" /> },
  { id: "pickup", label: "Pickup", icon: <GraduationCap className="h-4 w-4" aria-hidden="true" /> },
  { id: "emergency", label: "Emergency", icon: <AlertTriangle className="h-4 w-4" aria-hidden="true" /> },
  { id: "analytics", label: "Analytics", icon: <BarChart3 className="h-4 w-4" aria-hidden="true" /> },
  { id: "restrictions", label: "Restricted", icon: <ShieldBan className="h-4 w-4" aria-hidden="true" /> },
  { id: "audit", label: "Audit", icon: <ScrollText className="h-4 w-4" aria-hidden="true" /> },
];
export const tabHref = (id: string) => (id === "dashboard" ? "/portal/reception" : `/portal/reception/${id}`);

function Tabs({ role, active }: { role: string; active: string }) {
  const tabs = TABS.filter((t) => canSee(role, t.id));
  return (
    <nav aria-label="Reception sections" className="mb-4 print:hidden">
      <ul className="flex gap-1 overflow-x-auto rounded-2xl border border-white/70 bg-white/70 p-1 shadow-[0_8px_30px_rgba(20,40,63,0.06)] backdrop-blur-md">
        {tabs.map((t) => (
          <li key={t.id} className="shrink-0"><Link href={tabHref(t.id)} aria-current={active === t.id ? "page" : undefined}
            className={`flex items-center gap-1.5 rounded-xl px-3 py-2 text-sm font-medium transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#167C80] ${active === t.id ? "bg-[#167C80] text-white shadow-xs" : "text-[#475569] hover:bg-teal-50 hover:text-[#0f6b6f]"} ${t.id === "emergency" && active !== t.id ? "text-red-700 hover:bg-red-50 hover:text-red-800" : ""}`}>{t.icon}{t.label}</Link></li>))}
      </ul>
    </nav>
  );
}

/** One client for every reception section. Who may see what is decided by the role here for navigation and by the server on every call. */
export function ReceptionClient({ section, role, initialKind }: { section: ReceptionSection; role: string; initialKind?: string }) {
  const desk = isDeskRole(role);
  const meta = useResource((s) => (desk ? api.dashboard(null, { signal: s }) : Promise.resolve(null)), [desk]);
  const campuses = meta.data?.campuses ?? [];
  const active = desk ? section : "my-visitors";
  let body: ReactNode;
  if (!desk) body = <MyVisitorsScreen />;
  else switch (section) {
    case "dashboard": body = <DashboardScreen role={role} />; break;
    case "register": body = <RegisterScreen key={`${campuses.length}-${initialKind ?? ""}`} campuses={campuses} initialKind={initialKind} />; break;
    case "visitors": body = <VisitorsScreen role={role} campuses={campuses} />; break;
    case "appointments": body = <AppointmentsScreen role={role} campuses={campuses} />; break;
    case "approvals": body = <ApprovalsScreen role={role} />; break;
    case "pickup": body = <PickupScreen role={role} />; break;
    case "emergency": body = <EmergencyScreen campuses={campuses} />; break;
    case "analytics": body = <AnalyticsScreen campuses={campuses} />; break;
    case "restrictions": body = <RestrictionsScreen campuses={campuses} />; break;
    case "audit": body = <AuditScreen />; break;
    case "my-visitors": body = <MyVisitorsScreen />; break;
  }
  return (
    <div className="space-y-1">
      {desk ? <Tabs role={role} active={active} /> : <div className="mb-3 flex items-center gap-2 text-sm text-[#475569]"><Users className="h-4 w-4" aria-hidden="true" />Your visitors</div>}
      {meta.error && desk ? <Banner tone="warning">Some campus choices could not be loaded: {meta.error}</Banner> : null}
      {body}
    </div>
  );
}
