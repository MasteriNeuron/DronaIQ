import { formatInrFromPaise } from "../_lib/api";
import type { RevenueFigures } from "../_lib/overview";
import { EmptyState, FinCard, KpiTile } from "./FinanceUI";

export function RevenuePanel({ loading, revenue }: { loading: boolean; revenue: RevenueFigures | null }) {
  return (
    <FinCard className="p-5">
      <div className="mb-3">
        <h2 className="text-base font-bold text-[#0f1e3c]">Fee Revenue</h2>
        <p className="text-xs text-slate-500">Demand raised, collections and amounts still pending, as of today.</p>
      </div>
      {revenue === null ? (
        <p role={loading ? "status" : "alert"} className="text-sm text-slate-600">
          {loading ? "Loading fee revenue..." : "Fee revenue could not be loaded. Use Refresh Ledger to try again."}
        </p>
      ) : !revenue.invoiced ? (
        <EmptyState title="No fee invoices yet" description="Figures appear here once fee invoices are raised for the current session." />
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <KpiTile label="Fees Raised" value={formatInrFromPaise(revenue.demandPaise)} tone="navy" />
          <KpiTile label="Collected" value={formatInrFromPaise(revenue.collectedPaise)} tone="emerald" />
          <KpiTile label="Pending" value={formatInrFromPaise(revenue.pendingPaise)} tone="amber" />
          <KpiTile label="Collection Rate" value={`${revenue.collectionRatePct}%`} tone="gold" />
        </div>
      )}
    </FinCard>
  );
}
