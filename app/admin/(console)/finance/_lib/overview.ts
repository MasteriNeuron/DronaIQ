/**
 * Turns the finance overview's API responses into the figures on screen. `null` means "not known" (the request
 * failed or the field is absent), so that a failure is never shown to a school as a zero balance.
 */
export interface RevenueFigures {
  demandPaise: number; collectedPaise: number; pendingPaise: number; collectionRatePct: number; invoiced: boolean;
}
export interface CampusRow { campus: string; incomePaise: number; expensePaise: number; netPaise: number }
export interface Overview {
  incomePaise: number | null; expensePaise: number | null; surplusPaise: number | null;
  cashPaise: number | null; receivablesPaise: number | null;
  revenue: RevenueFigures | null; campuses: CampusRow[] | null;
}
export interface OverviewResponses {
  income: PromiseSettledResult<unknown>; cashFlow: PromiseSettledResult<unknown>; receivables: PromiseSettledResult<unknown>;
  revenue: PromiseSettledResult<unknown>; consolidation: PromiseSettledResult<unknown>;
}

const body = (r: PromiseSettledResult<unknown>): Record<string, unknown> =>
  r.status === "fulfilled" && r.value && typeof r.value === "object" ? (r.value as Record<string, unknown>) : {};
const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);

function revenueFigures(o: Record<string, unknown>): RevenueFigures | null {
  const demandPaise = num(o.total_demand_paise), collectedPaise = num(o.total_collected_paise), pendingPaise = num(o.total_pending_paise);
  if (demandPaise === null || collectedPaise === null || pendingPaise === null) return null;
  return {
    demandPaise, collectedPaise, pendingPaise, collectionRatePct: Number(o.collection_rate_pct) || 0,
    invoiced: Array.isArray(o.by_class) && o.by_class.length > 0,
  };
}

/** The API sends one row per campus and account type; the table shows one row per campus. */
function campusRows(rows: unknown): CampusRow[] | null {
  if (!Array.isArray(rows)) return null;
  const by = new Map<string, CampusRow>();
  for (const r of rows as Array<Record<string, unknown>>) {
    const type = r.account_type;
    if (type !== "income" && type !== "expense") continue;
    const campus = String(r.campus_code);
    const row = by.get(campus) ?? { campus, incomePaise: 0, expensePaise: 0, netPaise: 0 };
    if (type === "income") row.incomePaise += num(r.net_paise) ?? 0;
    else row.expensePaise += num(r.net_paise) ?? 0;
    row.netPaise = row.incomePaise - row.expensePaise;
    by.set(campus, row);
  }
  return [...by.values()];
}

export function readOverview(res: OverviewResponses): Overview {
  const ie = body(res.income);
  return {
    incomePaise: num(ie.total_income_paise),
    expensePaise: num(ie.total_expenditure_paise),
    surplusPaise: num(ie.net_surplus_or_deficit_paise),
    cashPaise: num(body(res.cashFlow).net_change_in_cash_paise),
    receivablesPaise: num(body(res.receivables).total_pending_paise),
    revenue: revenueFigures(body(res.revenue)),
    campuses: campusRows(body(res.consolidation).rows),
  };
}
