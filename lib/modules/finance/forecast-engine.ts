import { assertPaise } from "./money";

export type Horizon = 30 | 60 | 90;
const DAY = 86_400_000;
export const addDays = (iso: string, n: number): string => new Date(Date.parse(`${iso}T00:00:00Z`) + n * DAY).toISOString().slice(0, 10);
export const diffDays = (a: string, b: string): number => Math.round((Date.parse(`${a}T00:00:00Z`) - Date.parse(`${b}T00:00:00Z`)) / DAY);
const portion = (amount: number, b: number) => Math.round((amount * b) / 10_000);

export interface ForecastAssumptions {
  /** Share of fees not yet due that arrive, in basis points, per case. Income is never guaranteed, so three cases are always shown. */
  collection_bps: { low: number; base: number; high: number };
  /** Share of fees already overdue that arrive inside the horizon. */
  overdue_collection_bps: { low: number; base: number; high: number };
  collection_lag_days: number;
  overdue_arrival_days: number;
  refund_payout_day: number;
  avg_monthly_fee_per_student_paise: number;
}
export const DEFAULT_ASSUMPTIONS: ForecastAssumptions = {
  collection_bps: { low: 7_000, base: 9_000, high: 10_000 }, overdue_collection_bps: { low: 3_000, base: 5_000, high: 7_000 },
  collection_lag_days: 3, overdue_arrival_days: 14, refund_payout_day: 7, avg_monthly_fee_per_student_paise: 0,
};

export interface ForecastInputs {
  openingCashPaise: number; horizonDays: Horizon; asOf: string;
  expectedFeeInflows: ReadonlyArray<{ due_date: string; amount_paise: number }>;
  scheduledSalaries: ReadonlyArray<{ date: string; amount_paise: number }>;
  unpaidVendorInvoices: ReadonlyArray<{ due_date: string; amount_paise: number }>;
  approvedPoCommitments: ReadonlyArray<{ expected_on: string; amount_paise: number }>;
  pendingRefunds: ReadonlyArray<{ amount_paise: number }>;
  recurringExpenses: ReadonlyArray<{ label: string; amount_paise: number; day_of_month: number }>;
  assumptions?: Partial<ForecastAssumptions>;
}

type Case = "low" | "base" | "high";
interface Flows { inflow: number[]; outflow: number[] }

function flowsFor(i: ForecastInputs, a: ForecastAssumptions, c: Case): Flows {
  const n = i.horizonDays, inflow = new Array<number>(n + 1).fill(0), outflow = new Array<number>(n + 1).fill(0);
  const idx = (date: string) => Math.max(0, diffDays(date, i.asOf));
  const put = (arr: number[], day: number, amt: number) => { if (day <= n && amt > 0) arr[Math.max(day, 0)] = (arr[Math.max(day, 0)] ?? 0) + amt; };
  for (const f of i.expectedFeeInflows) {
    assertPaise(f.amount_paise, "fee inflow");
    const overdue = f.due_date < i.asOf;
    const day = overdue ? a.overdue_arrival_days : idx(f.due_date) + a.collection_lag_days;
    put(inflow, day, portion(f.amount_paise, overdue ? a.overdue_collection_bps[c] : a.collection_bps[c]));
  }
  for (const s of i.scheduledSalaries) put(outflow, idx(s.date), assertPaise(s.amount_paise, "salary"));
  for (const v of i.unpaidVendorInvoices) put(outflow, idx(v.due_date), assertPaise(v.amount_paise, "vendor invoice"));
  for (const p of i.approvedPoCommitments) put(outflow, idx(p.expected_on), assertPaise(p.amount_paise, "commitment"));
  for (const r of i.pendingRefunds) put(outflow, a.refund_payout_day, assertPaise(r.amount_paise, "refund"));
  for (const r of i.recurringExpenses) for (let d = 0; d <= n; d++) if (Number(addDays(i.asOf, d).slice(8, 10)) === r.day_of_month) put(outflow, d, assertPaise(r.amount_paise, r.label));
  return { inflow, outflow };
}

function summarise(i: ForecastInputs, f: Flows) {
  let bal = i.openingCashPaise, low = bal, lowDay = 0, inSum = 0, outSum = 0;
  const daily: number[] = [];
  for (let d = 1; d <= i.horizonDays; d++) {
    bal += (f.inflow[d] ?? 0) - (f.outflow[d] ?? 0); inSum += f.inflow[d] ?? 0; outSum += f.outflow[d] ?? 0; daily.push(bal);
    if (bal < low) { low = bal; lowDay = d; }
  }
  // day 0 flows (items already due today) land on the opening position
  const day0In = f.inflow[0] ?? 0, day0Out = f.outflow[0] ?? 0;
  return { inSum: inSum + day0In, outSum: outSum + day0Out, daily, day0: i.openingCashPaise + day0In - day0Out, low, lowDay };
}

export function buildCashFlowForecast(i: ForecastInputs) {
  assertPaise(i.openingCashPaise, "opening cash");
  const a: ForecastAssumptions = { ...DEFAULT_ASSUMPTIONS, ...i.assumptions, collection_bps: { ...DEFAULT_ASSUMPTIONS.collection_bps, ...i.assumptions?.collection_bps }, overdue_collection_bps: { ...DEFAULT_ASSUMPTIONS.overdue_collection_bps, ...i.assumptions?.overdue_collection_bps } };
  const results = (["low", "base", "high"] as const).map((c) => {
    const f = flowsFor(i, a, c);
    // fold day-0 movements into the opening balance so the running total stays honest
    const open = i.openingCashPaise + (f.inflow[0] ?? 0) - (f.outflow[0] ?? 0);
    const s = summarise({ ...i, openingCashPaise: open }, { inflow: [0, ...f.inflow.slice(1)], outflow: [0, ...f.outflow.slice(1)] });
    const closing = s.daily.length ? s.daily[s.daily.length - 1]! : open;
    const sum = (x: number[]) => x.reduce((n, v) => n + v, 0);
    return { c, f, open, s, closing, lowest: Math.min(open, s.low), inT: sum(f.inflow), outT: sum(f.outflow) };
  });
  const base = results.find((r) => r.c === "base")!;
  const date = (r: typeof base) => (r.s.low < r.open ? addDays(i.asOf, r.s.lowDay) : i.asOf);
  const buckets: Array<{ week: number; starts_on: string; ends_on: string; inflow_paise: number; outflow_paise: number; closing_paise: number }> = [];
  let running = base.open;
  for (let w = 0, start = 1; start <= i.horizonDays; w++, start += 7) {
    const end = Math.min(start + 6, i.horizonDays);
    let inflow = 0, outflow = 0;
    for (let d = start; d <= end; d++) { inflow += base.f.inflow[d] ?? 0; outflow += base.f.outflow[d] ?? 0; }
    running += inflow - outflow;
    buckets.push({ week: w + 1, starts_on: addDays(i.asOf, start), ends_on: addDays(i.asOf, end), inflow_paise: inflow, outflow_paise: outflow, closing_paise: running });
  }
  const view = (r: typeof base) => ({ closing_cash_paise: r.closing, lowest_projected_cash_paise: r.lowest, lowest_cash_date: date(r), has_shortfall: r.lowest < 0, total_expected_inflow_paise: r.inT, total_expected_outflow_paise: r.outT });
  return {
    horizon_days: i.horizonDays, as_of: i.asOf, opening_cash_paise: i.openingCashPaise,
    ...view(base), buckets, cases: { low_case: view(results[0]!), base_case: view(base), high_case: view(results[2]!) },
    assumptions: a,
    disclaimer: "Projection only. Fee inflows are estimates by case and are not guaranteed; outflows are those already known or approved.",
  };
}
export type CashFlowForecast = ReturnType<typeof buildCashFlowForecast>;

export interface ScenarioInputs {
  fee_collection_delta_pct?: number; extra_students?: number; salary_hike_pct?: number; one_time_capex_paise?: number; vendor_payment_delay_days?: number;
  avg_monthly_fee_per_student_paise?: number; capex_day?: number; budget_available_paise?: number;
}

/** Re-runs the same deterministic forecast with the scenario's changes applied, and returns the two side by side. */
export function runFinancialScenario(base: ForecastInputs, s: ScenarioInputs) {
  const baseline = buildCashFlowForecast(base);
  const feeFactor = 10_000 + Math.round((s.fee_collection_delta_pct ?? 0) * 100), salFactor = 10_000 + Math.round((s.salary_hike_pct ?? 0) * 100);
  const perStudent = s.avg_monthly_fee_per_student_paise ?? base.assumptions?.avg_monthly_fee_per_student_paise ?? DEFAULT_ASSUMPTIONS.avg_monthly_fee_per_student_paise;
  const extraFees: Array<{ due_date: string; amount_paise: number }> = [];
  if ((s.extra_students ?? 0) > 0 && perStudent > 0) for (let m = 0; m * 30 < base.horizonDays; m++) extraFees.push({ due_date: addDays(base.asOf, 5 + m * 30), amount_paise: (s.extra_students ?? 0) * perStudent });
  const delay = s.vendor_payment_delay_days ?? 0;
  const changed: ForecastInputs = {
    ...base,
    expectedFeeInflows: [...base.expectedFeeInflows.map((f) => ({ ...f, amount_paise: portion(f.amount_paise, feeFactor) })), ...extraFees],
    scheduledSalaries: base.scheduledSalaries.map((x) => ({ ...x, amount_paise: portion(x.amount_paise, salFactor) })),
    recurringExpenses: base.recurringExpenses.map((x) => (/salar/i.test(x.label) ? { ...x, amount_paise: portion(x.amount_paise, salFactor) } : x)),
    unpaidVendorInvoices: base.unpaidVendorInvoices.map((v) => ({ ...v, due_date: addDays(v.due_date, delay) })),
    approvedPoCommitments: [...base.approvedPoCommitments.map((p) => ({ ...p, expected_on: addDays(p.expected_on, delay) })), ...((s.one_time_capex_paise ?? 0) > 0 ? [{ expected_on: addDays(base.asOf, s.capex_day ?? 7), amount_paise: s.one_time_capex_paise! }] : [])],
  };
  const scenario = buildCashFlowForecast(changed);
  const pick = (f: CashFlowForecast) => ({ closing_cash_paise: f.closing_cash_paise, lowest_projected_cash_paise: f.lowest_projected_cash_paise, lowest_cash_date: f.lowest_cash_date, has_shortfall: f.has_shortfall, low_case_lowest_paise: f.cases.low_case.lowest_projected_cash_paise });
  const capexFits = s.budget_available_paise === undefined || (s.one_time_capex_paise ?? 0) <= s.budget_available_paise;
  return {
    inputs: s, baseline: pick(baseline), scenario: pick(scenario),
    delta: { closing_cash_paise: scenario.closing_cash_paise - baseline.closing_cash_paise, lowest_projected_cash_paise: scenario.lowest_projected_cash_paise - baseline.lowest_projected_cash_paise },
    budget_check: s.budget_available_paise === undefined ? "not_checked" : capexFits ? "within_budget" : "exceeds_budget",
    fits_cash_and_budget: !scenario.has_shortfall && capexFits, buckets: scenario.buckets,
  };
}
