export const FEE_EVENT_TYPES = [
  "fee.demand.generated",
  "fee.payment.received",
  "fee.payment.reversed",
  "fee.waiver.applied",
  "fee.adjustment.applied",
  "fee.reconciliation.completed",
  "fee.overdue",
] as const;

export type FeeEventType = (typeof FEE_EVENT_TYPES)[number];
