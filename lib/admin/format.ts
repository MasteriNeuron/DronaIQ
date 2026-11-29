/** Indian digit grouping, paise -> "₹1,23,456.50" (whole rupees drop the decimals). */
export function formatRupees(paise: number | bigint | string | null | undefined): string {
  const p = BigInt(paise ?? 0);
  const neg = p < 0n; const abs = neg ? -p : p;
  const rupees = abs / 100n, pp = abs % 100n;
  const s = rupees.toString();
  const grouped = s.length <= 3 ? s : s.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ",") + "," + s.slice(-3);
  return `${neg ? "-" : ""}₹${grouped}${pp === 0n ? "" : "." + pp.toString().padStart(2, "0")}`;
}

/** "1,250.50" / "1250" -> paise, using integer math only. Returns null for anything that is not a positive money amount. */
export function parseRupeesToPaise(input: unknown): number | null {
  if (typeof input !== "string") return null;
  const m = /^\s*(\d{1,9})(?:\.(\d{1,2}))?\s*$/.exec(input.replace(/[,₹\s]/g, ""));
  if (!m) return null;
  const paise = Number(m[1]) * 100 + Number((m[2] ?? "").padEnd(2, "0") || "0");
  return paise > 0 && Number.isSafeInteger(paise) ? paise : null;
}

export const formatDate = (iso: string | null | undefined): string =>
  iso ? new Date(iso.length === 10 ? `${iso}T00:00:00+05:30` : iso).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric", timeZone: "Asia/Kolkata" }) : "–";

export const istToday = (now = Date.now()): string => new Date(now + 5.5 * 3600_000).toISOString().slice(0, 10);

/** Digits only, India default: "98765 43210" / "+91 98765 43210" -> "919876543210". */
export function waDigits(phone: string): string | null {
  const d = phone.replace(/\D/g, "");
  if (d.length === 10 && /^[6-9]/.test(d)) return `91${d}`;
  if (d.length === 12 && d.startsWith("91") && /^[6-9]/.test(d[2]!)) return d;
  return null;
}
