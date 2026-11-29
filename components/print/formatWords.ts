const ONES = [
  "",
  "One",
  "Two",
  "Three",
  "Four",
  "Five",
  "Six",
  "Seven",
  "Eight",
  "Nine",
  "Ten",
  "Eleven",
  "Twelve",
  "Thirteen",
  "Fourteen",
  "Fifteen",
  "Sixteen",
  "Seventeen",
  "Eighteen",
  "Nineteen",
] as const;

const TENS = [
  "",
  "",
  "Twenty",
  "Thirty",
  "Forty",
  "Fifty",
  "Sixty",
  "Seventy",
  "Eighty",
  "Ninety",
] as const;

function twoDigitsToWords(n: number): string {
  if (n <= 0) return "";
  if (n < 20) return ONES[n]!;
  const ten = Math.floor(n / 10);
  const unit = n % 10;
  return unit > 0 ? `${TENS[ten]!}-${ONES[unit]!}` : TENS[ten]!;
}

function threeDigitsToWords(n: number): string {
  if (n <= 0) return "";
  const hundred = Math.floor(n / 100);
  const rem = n % 100;
  const parts: string[] = [];
  if (hundred > 0) parts.push(`${ONES[hundred]!} Hundred`);
  if (rem > 0) parts.push(twoDigitsToWords(rem));
  return parts.join(" ");
}

function indianWholeNumberToWords(n: number): string {
  if (n === 0) return "Zero";

  // Split using exact Indian grouping: [last 3], then pairs of 2: Thousand (10^3), Lakh (10^5), Crore (10^7), Arab (10^9), Kharab (10^11), Neel (10^13)
  let remaining = n;
  const lastThree = remaining % 1000;
  remaining = Math.floor(remaining / 1000);

  const scaleNames = ["Thousand", "Lakh", "Crore", "Arab", "Kharab", "Neel"] as const;
  const parts: string[] = [];

  if (lastThree > 0) {
    parts.unshift(threeDigitsToWords(lastThree));
  }

  let scaleIdx = 0;
  while (remaining > 0 && scaleIdx < scaleNames.length) {
    const group = remaining % 100;
    remaining = Math.floor(remaining / 100);
    if (group > 0) {
      parts.unshift(`${twoDigitsToWords(group)} ${scaleNames[scaleIdx]!}`);
    }
    scaleIdx += 1;
  }

  if (remaining > 0) {
    parts.unshift(indianWholeNumberToWords(remaining));
  }

  return parts.join(" ");
}

export const INVALID_AMOUNT_WORDS_FALLBACK = "Invalid Amount";
export const INVALID_DATE_WORDS_FALLBACK = "Invalid Date";

/**
 * Deterministically converts integer paise into formal Indian English currency words.
 * Rejects floats, NaN, Infinity, and unsafe integers gracefully.
 */
export function inrPaiseToWords(paise: number): string {
  if (typeof paise !== "number" || !Number.isSafeInteger(paise)) {
    return INVALID_AMOUNT_WORDS_FALLBACK;
  }

  if (paise === 0) {
    return "Rupees Zero Only";
  }

  const isNegative = paise < 0;
  const abs = Math.abs(paise);
  const wholeRupees = Math.floor(abs / 100);
  const remPaise = abs % 100;

  const rupeeWords = indianWholeNumberToWords(wholeRupees);
  const paiseWords = remPaise > 0 ? twoDigitsToWords(remPaise) : "";

  const base = paiseWords
    ? `Rupees ${rupeeWords} and Paise ${paiseWords} Only`
    : `Rupees ${rupeeWords} Only`;

  return isNegative ? `Minus ${base}` : base;
}

const ORDINAL_DAYS = [
  "",
  "First",
  "Second",
  "Third",
  "Fourth",
  "Fifth",
  "Sixth",
  "Seventh",
  "Eighth",
  "Ninth",
  "Tenth",
  "Eleventh",
  "Twelfth",
  "Thirteenth",
  "Fourteenth",
  "Fifteenth",
  "Sixteenth",
  "Seventeenth",
  "Eighteenth",
  "Nineteenth",
  "Twentieth",
  "Twenty-First",
  "Twenty-Second",
  "Twenty-Third",
  "Twenty-Fourth",
  "Twenty-Fifth",
  "Twenty-Sixth",
  "Twenty-Seventh",
  "Twenty-Eighth",
  "Twenty-Ninth",
  "Thirtieth",
  "Thirty-First",
] as const;

const MONTHS = [
  "",
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
] as const;

function yearToWords(year: number): string {
  const thousands = Math.floor(year / 1000);
  const rem = year % 1000;
  const parts: string[] = [];
  if (thousands > 0) parts.push(`${ONES[thousands]!} Thousand`);
  if (rem > 0) parts.push(threeDigitsToWords(rem));
  return parts.join(" ");
}

/**
 * Converts a strict calendar date-only string (`YYYY-MM-DD`) into formal certificate date words
 * without timezone shifts (e.g. `"2012-08-15"` -> `"Fifteenth August Two Thousand Twelve"`).
 */
export function dateToWords(isoDate: string): string {
  if (typeof isoDate !== "string") return INVALID_DATE_WORDS_FALLBACK;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate.trim());
  if (!match) return INVALID_DATE_WORDS_FALLBACK;

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);

  if (year < 1900 || year > 2199 || month < 1 || month > 12 || day < 1 || day > 31) {
    return INVALID_DATE_WORDS_FALLBACK;
  }

  const utc = new Date(Date.UTC(year, month - 1, day));
  if (
    utc.getUTCFullYear() !== year ||
    utc.getUTCMonth() !== month - 1 ||
    utc.getUTCDate() !== day
  ) {
    return INVALID_DATE_WORDS_FALLBACK;
  }

  const dayWord = ORDINAL_DAYS[day];
  const monthWord = MONTHS[month];
  if (!dayWord || !monthWord) return INVALID_DATE_WORDS_FALLBACK;

  return `${dayWord} ${monthWord} ${yearToWords(year)}`;
}
