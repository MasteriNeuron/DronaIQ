/** Turns the server's caf_dashboard_v1 answer into the numbers and alerts the dashboard shows. Pure, so it is unit tested. */

export interface DashboardSummary {
  salesPaise: number;
  orders: number;
  mealsIssued: number;
  openShifts: number;
  pendingRefunds: number;
  productions: number;
  shiftsToReview: number;
  stockShort: string[];
  alerts: { kind: string; message: string }[];
}

const obj = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const num = (v: unknown): number => {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" ? Number(v) : NaN;
  return Number.isFinite(n) ? n : 0;
};
const sum = (v: unknown): number => Object.values(obj(v)).reduce<number>((a, b) => a + num(b), 0);
const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string" && x.trim() !== "") : []);

export function summariseDashboard(raw: unknown): DashboardSummary {
  const d = obj(raw);
  const sales = obj(d.sales_today);
  const stockShort = strings(d.stock_short_for_today);
  const shiftsToReview = num(d.shifts_to_review);
  const enrolmentsEnding = num(d.enrolments_ending_7_days);
  const docsExpiring = num(d.documents_expiring_30_days);
  const alerts: { kind: string; message: string }[] = [];
  if (d.closed_today === true) alerts.push({ kind: "Closed today", message: "This facility is marked closed for today, so no meals or sales can be recorded." });
  if (stockShort.length > 0) alerts.push({ kind: "Stock short", message: `Not enough stock for today's planned production: ${stockShort.join(", ")}.` });
  if (shiftsToReview > 0) alerts.push({ kind: "Shifts to review", message: `${shiftsToReview} closed cashier shift(s) are waiting for a manager's review.` });
  if (enrolmentsEnding > 0) alerts.push({ kind: "Meal plans ending", message: `${enrolmentsEnding} meal plan enrolment(s) end within 7 days.` });
  if (docsExpiring > 0) alerts.push({ kind: "Documents expiring", message: `${docsExpiring} compliance document(s) expire within 30 days.` });
  return {
    salesPaise: num(sales.sales_paise),
    orders: num(sales.orders),
    mealsIssued: sum(d.meals_today),
    openShifts: Array.isArray(d.open_shifts) ? d.open_shifts.length : 0,
    pendingRefunds: num(d.pending_refunds),
    productions: sum(d.productions_today),
    shiftsToReview,
    stockShort,
    alerts,
  };
}
