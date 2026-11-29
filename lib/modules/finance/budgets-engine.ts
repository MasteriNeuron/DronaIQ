import { assertPaise, bps, pctFromBps } from "./money";

export interface BudgetLineFigures { revised_paise: number; committed_paise: number; actual_spent_paise: number; allocated_paise?: number }

/** What is really free: revised budget minus money already promised (committed) and already spent. Never "allocated minus paid". */
export const availablePaise = (l: BudgetLineFigures): number => assertPaise(l.revised_paise, "revised") - assertPaise(l.committed_paise, "committed") - assertPaise(l.actual_spent_paise, "actual");

export function evaluateBudgetAvailability(line: BudgetLineFigures, requestedPaise: number) {
  assertPaise(requestedPaise, "requested amount");
  if (requestedPaise < 0) throw new Error("requested amount cannot be negative");
  const available = availablePaise(line);
  const shortfall = Math.max(requestedPaise - Math.max(available, 0), 0);
  return {
    available_paise: available, requested_paise: requestedPaise, shortfall_paise: shortfall, within_budget: shortfall === 0,
    available_after_paise: available - requestedPaise,
    /** A shortfall is never silently allowed: someone with authority must approve an override or move budget across. */
    requires_approval_or_reallocation: shortfall > 0,
  };
}

export interface VarianceLineInput extends BudgetLineFigures { budget_line_id?: string; category_label: string; alert_threshold_pct: number; budget_name?: string; account_code?: string }

export function computeBudgetVarianceReport(lines: readonly VarianceLineInput[]) {
  const rows = lines.map((l) => {
    const used = l.committed_paise + l.actual_spent_paise, available = availablePaise(l);
    const utilBps = bps(used, l.revised_paise);
    return {
      ...l, committed_paise: l.committed_paise, actual_spent_paise: l.actual_spent_paise, available_paise: available,
      utilization_bps: utilBps, utilization_pct: pctFromBps(utilBps), actual_only_utilization_pct: pctFromBps(bps(l.actual_spent_paise, l.revised_paise)),
      alert: used > l.revised_paise ? ("overrun" as const) : utilBps >= l.alert_threshold_pct * 100 ? ("threshold" as const) : null,
    };
  });
  const sum = (k: "revised_paise" | "committed_paise" | "actual_spent_paise") => rows.reduce((s, r) => s + r[k], 0);
  const revised = sum("revised_paise"), committed = sum("committed_paise"), actual = sum("actual_spent_paise");
  return {
    lines: rows,
    totals: { revised_paise: revised, committed_paise: committed, actual_spent_paise: actual, available_paise: revised - committed - actual, utilization_pct: pctFromBps(bps(committed + actual, revised)) },
    alerts: rows.filter((r) => r.alert !== null).map((r) => ({ category_label: r.category_label, budget_line_id: r.budget_line_id, alert: r.alert, utilization_pct: r.utilization_pct })),
  };
}
