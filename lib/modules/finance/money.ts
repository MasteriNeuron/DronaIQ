/** Money is integer paise everywhere. These helpers are the only place a rupee string is read or written. */
export class MoneyError extends Error { constructor(m: string) { super(m); this.name = "MoneyError"; } }

export function assertPaise(n: unknown, label = "amount"): number {
  if (typeof n !== "number" || !Number.isSafeInteger(n)) throw new MoneyError(`${label} must be a whole number of paise`);
  return n;
}

/** "39764", "39,764.50" or "₹ 39764.5" -> paise. Exactly 0-2 decimals; no floating point is involved. */
export function rupeesToPaise(raw: string): number {
  const s = raw.replace(/[₹\s,]/g, "").replace(/^Rs\.?/i, "");
  const m = /^(-?)(\d{1,12})(?:\.(\d{1,2}))?$/.exec(s);
  if (!m) throw new MoneyError(`"${raw}" is not a valid rupee amount`);
  const paise = Number(m[2]) * 100 + Number((m[3] ?? "").padEnd(2, "0") || "0");
  return m[1] ? -paise : paise;
}

export function formatRupees(paise: number): string {
  const neg = paise < 0, p = Math.abs(paise);
  return `${neg ? "-" : ""}${Math.floor(p / 100)}.${String(p % 100).padStart(2, "0")}`;
}

/** Integer basis-point share, rounded half up. 3 of 4 = 7500. */
export const bps = (part: number, whole: number): number => (whole <= 0 ? 0 : Math.round((part * 10_000) / whole));
export const pctFromBps = (b: number): number => Math.round(b) / 100;
