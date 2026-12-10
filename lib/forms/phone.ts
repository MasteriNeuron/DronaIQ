/**
 * Mobile numbers for DronaIQ forms and Eklavya: India first, plus the Gulf countries and Nepal where many CBSE schools
 * are. Each country has its own length and starting digits, so a 10-digit Indian number can't be sent with Bangladesh's
 * flag, and 9999999999 or 1234567890 are refused. The value stored is always E.164 (+919876543210).
 */

export type CountryCode = "IN" | "AE" | "SA" | "QA" | "OM" | "KW" | "BH" | "NP";

export type PhoneCountry = { code: CountryCode; name: string; flag: string; dial: string; digits: number; starts: RegExp; example: string; trunk?: string };

export const PHONE_COUNTRIES: readonly PhoneCountry[] = [
  { code: "IN", name: "India", flag: "🇮🇳", dial: "91", digits: 10, starts: /^[6-9]/, example: "98110 45678", trunk: "0" },
  { code: "AE", name: "United Arab Emirates", flag: "🇦🇪", dial: "971", digits: 9, starts: /^5[024568]/, example: "50 123 4567", trunk: "0" },
  { code: "SA", name: "Saudi Arabia", flag: "🇸🇦", dial: "966", digits: 9, starts: /^5/, example: "51 234 5678", trunk: "0" },
  { code: "QA", name: "Qatar", flag: "🇶🇦", dial: "974", digits: 8, starts: /^[3567]/, example: "3312 3456" },
  { code: "OM", name: "Oman", flag: "🇴🇲", dial: "968", digits: 8, starts: /^[79]/, example: "9212 3456" },
  { code: "KW", name: "Kuwait", flag: "🇰🇼", dial: "965", digits: 8, starts: /^[4569]/, example: "5012 3456" },
  { code: "BH", name: "Bahrain", flag: "🇧🇭", dial: "973", digits: 8, starts: /^[36]/, example: "3600 1234" },
  { code: "NP", name: "Nepal", flag: "🇳🇵", dial: "977", digits: 10, starts: /^9[78]/, example: "984 1234567" },
];

const BY_CODE = new Map(PHONE_COUNTRIES.map((c) => [c.code, c]));
/** Dial codes of countries we do not take, so a pasted foreign number gets a clear reason instead of "invalid". */
const OTHER_DIALS: Readonly<Record<string, string>> = { "880": "Bangladesh", "92": "Pakistan", "94": "Sri Lanka", "975": "Bhutan", "960": "Maldives", "1": "the US or Canada", "44": "the UK", "61": "Australia", "65": "Singapore", "60": "Malaysia" };

export const isCountryCode = (v: unknown): v is CountryCode => typeof v === "string" && BY_CODE.has(v as CountryCode);
export const phoneCountry = (code: CountryCode = "IN"): PhoneCountry => BY_CODE.get(code) ?? (PHONE_COUNTRIES[0] as PhoneCountry);

export type PhoneCheck = { ok: true; value: string; country: CountryCode; national: string } | { ok: false; error: string };

/** A number nobody owns: one digit repeated, or a straight run like 1234567890. */
function implausible(n: string): boolean {
  if (/^(\d)\1+$/.test(n)) return true;
  if (/(\d)\1{6,}/.test(n)) return true; // seven of the same digit in a row
  const up = "01234567890123456789", down = "98765432109876543210";
  return up.includes(n) || down.includes(n);
}

/**
 * Checks a mobile number against the chosen country. A number typed with its own +code (or 00code) is read with that
 * code: if it names another supported country, that country is used; if it names a country we don't serve, the
 * person is told which country the number belongs to.
 */
export function checkPhone(raw: unknown, countryCode: CountryCode = "IN"): PhoneCheck {
  let s = typeof raw === "string" ? raw.replace(/[\s().-]/g, "") : "";
  if (!s) return { ok: false, error: "Enter your mobile number." };
  if (!/^\+?\d+$/.test(s)) return { ok: false, error: "Use digits only, like 98765 43210." };
  let country = phoneCountry(countryCode);
  const intl = s.startsWith("+") ? s.slice(1) : s.startsWith("00") ? s.slice(2) : null;
  if (intl !== null) {
    // longest dial code first, so +971 is never read as +97x of another country
    const match = [...PHONE_COUNTRIES].sort((a, b) => b.dial.length - a.dial.length).find((c) => intl.startsWith(c.dial));
    if (match) { country = match; s = intl.slice(match.dial.length); }
    else {
      const other = Object.keys(OTHER_DIALS).find((d) => intl.startsWith(d));
      if (other) return { ok: false, error: `+${other} is a number from ${OTHER_DIALS[other]}. Choose your country's flag and enter a mobile number from that country.` };
      return { ok: false, error: `Choose the flag for your country, then enter the number without the + code.` };
    }
  } else if (s.length === country.dial.length + country.digits && s.startsWith(country.dial)) {
    s = s.slice(country.dial.length); // 919876543210 typed without the +
  } else if (country.trunk && s.length === country.digits + 1 && s.startsWith(country.trunk)) {
    s = s.slice(1); // 09876543210
  }
  if (s.length !== country.digits) return { ok: false, error: `A ${country.name} mobile number has ${country.digits} digits (for example ${country.example}).` };
  if (!country.starts.test(s)) return { ok: false, error: `That isn't a ${country.name} mobile number. Check the first digits (for example ${country.example}).` };
  if (implausible(s)) return { ok: false, error: "That number doesn't look real. Enter the mobile number you use." };
  return { ok: true, value: `+${country.dial}${s}`, country: country.code, national: s };
}

/** For showing a stored E.164 number back with its flag. */
export function splitE164(e164: string): { country: CountryCode; national: string } | null {
  const d = e164.replace(/^\+/, "");
  const c = PHONE_COUNTRIES.find((x) => d.startsWith(x.dial) && d.length === x.dial.length + x.digits);
  return c ? { country: c.code, national: d.slice(c.dial.length) } : null;
}
