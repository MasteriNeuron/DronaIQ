import type { ReactNode } from "react";
import Link from "next/link";
import { requireAdmin } from "@/lib/admin/server";
import { FinanceSubNav } from "./_components/FinanceSubNav";
import "./_styles/finance.css";

export default async function FinanceLayout({ children }: { children: ReactNode }) {
  const ctx = await requireAdmin("/admin/finance", "fees.view");

  return (
    <div className="fin-shell mx-auto max-w-7xl space-y-5 px-4 py-6 sm:px-6">
      <header className="fin-hero fin-no-print px-6 py-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-[0.18em] text-[#e5c97a]">
              Module 12 · Finance & Accounting Ledger
            </p>
            <h1 className="mt-1 text-2xl font-extrabold tracking-tight text-white">
              Finance, General Ledger & Statements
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
              href="/admin/fees"
              className="rounded-lg border border-white/20 bg-white/10 px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-white/20"
            >
              M11 Fees & Collections →
            </Link>
          </div>
        </div>
      </header>

      <FinanceSubNav />

      <main>{children}</main>
    </div>
  );
}
