/**
 * Formats an integer amount in paise as exact Indian Rupee currency with lakh/crore grouping.
 * Examples:
 *  - 15000000 -> "₹1,50,000"
 *  - 12543250 -> "₹1,25,432.50"
 *  - 0        -> "₹0"
 *  - -250000  -> "-₹2,500"
 */
export function formatInrFromPaise(paise: number | null | undefined): string {
  if (paise === null || paise === undefined || typeof paise !== "number" || !Number.isFinite(paise)) {
    return "—";
  }

  const wholePaise = BigInt(Math.trunc(paise));
  const neg = wholePaise < 0n;
  const abs = neg ? -wholePaise : wholePaise;

  const rupees = abs / 100n;
  const remPaise = abs % 100n;
  const rupeeStr = rupees.toString();

  const grouped =
    rupeeStr.length <= 3
      ? rupeeStr
      : `${rupeeStr.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ",")},${rupeeStr.slice(-3)}`;

  const decimals = remPaise === 0n ? "" : `.${remPaise.toString().padStart(2, "0")}`;
  return `${neg ? "-" : ""}₹${grouped}${decimals}`;
}

/**
 * Formats integer paise in compact Indian scale ("₹12.50 L", "₹1.50 Cr") for KPI cards.
 * Always pair with `formatInrFromPaise(paise)` in a `title` attribute so exact amounts remain inspectable.
 */
export function formatInrCompactFromPaise(paise: number | null | undefined): string {
  if (paise === null || paise === undefined || typeof paise !== "number" || !Number.isFinite(paise)) {
    return "—";
  }

  const absPaise = Math.abs(Math.trunc(paise));
  const absRupees = absPaise / 100;
  const sign = paise < 0 ? "-" : "";

  // 1 Crore = 1,00,00,000 rupees = 1,000,000,000 paise
  if (absRupees >= 10_000_000) {
    return `${sign}₹${(absRupees / 10_000_000).toFixed(2)} Cr`;
  }
  // 1 Lakh = 1,00,000 rupees = 10,000,000 paise
  if (absRupees >= 100_000) {
    return `${sign}₹${(absRupees / 100_000).toFixed(2)} L`;
  }

  return formatInrFromPaise(paise);
}

/**
 * Formats an ISO timestamp or `YYYY-MM-DD` date-only string in `Asia/Kolkata` timezone.
 * Date-only strings are anchored at `+05:30` midnight so they never shift backward a day.
 */
export function formatIstDate(iso: string | null | undefined): string {
  if (!iso || typeof iso !== "string") return "—";
  const trimmed = iso.trim();
  if (!trimmed) return "—";

  const normalized = /^\d{4}-\d{2}-\d{2}$/.test(trimmed)
    ? `${trimmed}T00:00:00+05:30`
    : trimmed;

  const date = new Date(normalized);
  if (Number.isNaN(date.getTime())) return "—";

  return date.toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    timeZone: "Asia/Kolkata",
  });
}

/**
 * Formats a timestamp with date and time in `Asia/Kolkata` timezone.
 */
export function formatIstDateTime(iso: string | null | undefined): string {
  if (!iso || typeof iso !== "string") return "—";
  const date = new Date(iso.trim());
  if (Number.isNaN(date.getTime())) return "—";

  return date.toLocaleString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
    timeZone: "Asia/Kolkata",
  });
}

/**
 * Returns today's date string (`YYYY-MM-DD`) in `Asia/Kolkata`.
 */
export function getIstTodayYmd(now: Date = new Date()): string {
  const istMs = now.getTime() + 330 * 60_000;
  return new Date(istMs).toISOString().slice(0, 10);
}

/**
 * Returns a calm time-of-day greeting evaluated in `Asia/Kolkata`.
 */
export function getIstGreeting(now: Date = new Date()): string {
  const istMs = now.getTime() + 330 * 60_000;
  const hour = new Date(istMs).getUTCHours();
  if (hour < 12) return "Good morning";
  if (hour < 17) return "Good afternoon";
  return "Good evening";
}

/**
 * Formats a backend-supplied percentage (already 0..100, never multiplied by 100).
 */
export function formatPct(value: number | null | undefined): string {
  if (value === null || value === undefined || typeof value !== "number" || !Number.isFinite(value)) {
    return "—";
  }
  const rounded = Math.round(value * 10) / 10;
  return Number.isInteger(rounded) ? `${rounded}%` : `${rounded.toFixed(1)}%`;
}
