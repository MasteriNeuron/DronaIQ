"use client";

import { ConsoleDock } from "@/components/admin/ConsoleDock";
import { PortalShell } from "@/components/portal/PortalShell";
import { PARENT_NAV } from "@/components/portal-nav/parentNav";
import { PRINCIPAL_NAV } from "@/components/portal-nav/principalNav";
import { WorkspaceSwitcher } from "@/components/portal-nav/WorkspaceSwitcher";

const cards = ["Attendance today", "Fees due this week", "Homework set", "Circulars to read", "Upcoming exams", "Transport"];

/** Sample-data frames for the dock fixture (see page.tsx). */
export function DockFixture({ view }: { view: "principal" | "parent" | "console" }) {
  const body = (
    <div className="grid gap-4 sm:grid-cols-2">
      {cards.map((c) => (
        <div key={c} className="rounded-2xl border border-[#E2E8F0] bg-white p-5 shadow-xs">
          <p className="text-sm font-semibold text-[#14283F]">{c}</p>
          <p className="mt-2 text-xs text-[#64748B]">Sample data for the layout check.</p>
        </div>
      ))}
    </div>
  );
  if (view === "console") {
    const items = [
      { href: "/dashboard", label: "Command Centre", locked: false },
      { href: "/dashboard/people", label: "Students & Staff", locked: false },
      { href: "/dashboard/fees", label: "Fees & Tally", locked: false },
      { href: "/dashboard/admissions", label: "Admissions", locked: false },
      { href: "/dashboard/compliance", label: "Compliance", locked: true },
      { href: "/dashboard/billing", label: "Plan & Billing", locked: false },
      { href: "/dashboard/integrations", label: "Integrations", locked: false },
    ];
    return (
      <div className="min-h-dvh bg-adm-canvas px-4 py-5">
        {body}
        <ConsoleDock items={items} portal={{ href: "/portal/principal", label: "Principal portal" }} tenantName="Aurora Public School" roleLabel="Principal" />
      </div>
    );
  }
  const parent = view === "parent";
  return (
    <PortalShell
      roleLabel={parent ? "Parent" : "Principal"}
      workspaceTitle={parent ? "Parent Portal" : "Principal Command Centre"}
      schoolName="Aurora Public School"
      userLabel="sample@dronaiq.in"
      navGroups={parent ? PARENT_NAV : PRINCIPAL_NAV}
      homeHref={parent ? "/portal/parent" : "/portal/principal"}
      drawerSlot={<WorkspaceSwitcher activeWorkspace={parent ? "parent" : "principal"} role={parent ? "parent" : "principal"} schoolName="Aurora Public School" variant="panel" />}
      companion={<span hidden />}
    >
      {body}
    </PortalShell>
  );
}
