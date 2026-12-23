import type { ReactNode } from "react";
import { requireAdmin } from "@/lib/admin/server";
import { RecSubNav } from "./_components/RecSubNav";
import "./_styles/recruitment.css";

export default async function RecruitmentLayout({ children }: { children: ReactNode }) {
  const ctx = await requireAdmin("/admin/recruitment", "attendance.view");

  return (
    <div className="rec-shell mx-auto max-w-7xl space-y-5 px-4 py-6 sm:px-6 lg:px-8">
      <header className="rec-hero rec-no-print px-6 py-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <p className="text-xs font-bold uppercase tracking-[0.18em] text-[#e7cb83]">
              {ctx.tenantName} · Module 14
            </p>
            <h1 className="mt-1 text-2xl font-extrabold tracking-tight text-white">
              Recruitment &amp; Employee Lifecycle
            </h1>
            <p className="mt-1 max-w-2xl text-xs text-slate-200/90">
              Workforce planning, privacy-audited candidate pipeline, blind panel interviews,
              maker-checker offers, BGV, and governed M13 onboarding handoff.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <span className="rounded-full border border-[#c8a24a]/40 bg-white/10 px-3 py-1 text-xs font-semibold capitalize text-[#f5df9d]">
              Role: {ctx.role.replace("_", " ")}
            </span>
          </div>
        </div>
      </header>

      <RecSubNav />

      <main>{children}</main>
    </div>
  );
}
