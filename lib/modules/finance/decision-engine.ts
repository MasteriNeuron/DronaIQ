import { evaluateBudgetAvailability, type BudgetLineFigures } from "./budgets-engine";
import { formatRupees } from "./money";

export interface AffordabilityPolicy { principal_approval_above_paise: number; min_cash_buffer_paise: number }
export const DEFAULT_AFFORDABILITY_POLICY: AffordabilityPolicy = { principal_approval_above_paise: 5_000_000, min_cash_buffer_paise: 0 };
const rs = (p: number) => `Rs ${formatRupees(p)}`;

/**
 * Answers "can we afford this?" only from figures the system holds: the bank balance, the forecast's lowest point and the budget line.
 * Every sentence in `reasons` states a number that is also in `facts`, so the answer can be checked and nothing is invented.
 */
export function evaluatePurchaseAffordability(i: {
  currentCashPaise: number; forecast: { lowest_projected_cash_paise: number; lowest_cash_date: string | null; has_shortfall: boolean; horizon_days: number } | null;
  budgetLine: BudgetLineFigures | null; proposedAmountPaise: number; purchaseLabel: string; policy?: Partial<AffordabilityPolicy>;
}) {
  const policy = { ...DEFAULT_AFFORDABILITY_POLICY, ...i.policy }, amount = i.proposedAmountPaise;
  const reasons: string[] = [], conditions: string[] = [];
  const cashAfter = i.currentCashPaise - amount;
  // conservative: assume the purchase is paid at the start, so the forecast's low point drops by the full amount
  const lowestAfter = i.forecast ? i.forecast.lowest_projected_cash_paise - amount : null;
  const budget = i.budgetLine ? evaluateBudgetAvailability(i.budgetLine, amount) : null;
  let verdict: "affordable" | "affordable_with_conditions" | "not_recommended" = "affordable";

  reasons.push(`Cash in bank and clearing is ${rs(i.currentCashPaise)}; after paying ${rs(amount)} it would be ${rs(cashAfter)}.`);
  if (cashAfter < policy.min_cash_buffer_paise) { verdict = "not_recommended"; reasons.push("The purchase would take cash below the minimum buffer today."); }
  if (!i.forecast) conditions.push("No cash-flow forecast has been generated yet; run one before committing.");
  else {
    reasons.push(`Over the next ${i.forecast.horizon_days} days the forecast's lowest point is ${rs(i.forecast.lowest_projected_cash_paise)}${i.forecast.lowest_cash_date ? ` on ${i.forecast.lowest_cash_date}` : ""}; with this purchase it would be ${rs(lowestAfter!)}.`);
    if (lowestAfter! < policy.min_cash_buffer_paise) { verdict = "not_recommended"; reasons.push("With this purchase the forecast goes below the minimum cash buffer."); }
    else if (i.forecast.has_shortfall) conditions.push("The forecast already shows a shortfall; confirm collections first.");
  }
  if (budget) {
    reasons.push(`The budget line has ${rs(budget.available_paise)} available after commitments and spend.`);
    if (!budget.within_budget) { if (verdict === "affordable") verdict = "affordable_with_conditions"; conditions.push(`This exceeds the budget line by ${rs(budget.shortfall_paise)}; a principal override or a budget revision is needed.`); }
  } else conditions.push("No budget line is linked, so the budget cannot be checked.");
  const approval_required = amount > policy.principal_approval_above_paise || (budget !== null && !budget.within_budget) ? "principal" : "accountant";
  if (verdict === "affordable" && conditions.length > 0) verdict = "affordable_with_conditions";
  return {
    purchase: i.purchaseLabel, verdict, approval_required, reasons, conditions, grounded: true as const,
    facts: { current_cash_paise: i.currentCashPaise, proposed_amount_paise: amount, cash_after_purchase_paise: cashAfter, forecast_lowest_paise: i.forecast?.lowest_projected_cash_paise ?? null, forecast_lowest_after_purchase_paise: lowestAfter,
      budget_available_paise: budget?.available_paise ?? null, budget_shortfall_paise: budget?.shortfall_paise ?? null, policy },
  };
}
