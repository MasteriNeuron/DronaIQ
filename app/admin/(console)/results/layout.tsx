import type { ReactNode } from "react";
import Link from "next/link";
import { requireAdmin } from "@/lib/admin/server";
import { ResultsSubNav } from "./_components/ResultsSubNav";
import "./_styles/results.css";

export default async function ResultsLayout({ children }: { children: ReactNode }) {
  const ctx = await requireAdmin("/admin/results", "attendance.view");

  return (
    <div className="res-shell mx-auto max-w-7xl space-y-5 px-4 py-6 sm:px-6">
      <header className="res-hero res-no-print px-6 py-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-[0.18em] text-[#e5c97a]">
              Module 10 · Official Results & Report Cards
            </p>
            <h1 className="mt-1 text-2xl font-extrabold tracking-tight text-white">
              Results & Report Cards Console
            </h1>
            <p className="mt-1 text-xs text-slate-200/90">
              {ctx.tenantName} · Role:{" "}
              <span className="font-semibold capitalize text-[#f3dca0]">
                {ctx.role.replace("_", " ")}
              </span>
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Link
              href="/admin/exams"
              className="rounded-lg border border-white/20 bg-white/10 px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-white/20"
            >
              ← M9 Examinations & Marks Entry
            </Link>
          </div>
        </div>
      </header>

      <ResultsSubNav />

      <main>{children}</main>
    </div>
  );
}
