/**
 * India PIN codes against states, with no network: the first digits of a PIN name its postal circle (India Post), so
 * 536332 can never be in Uttar Pradesh. Where a circle spans two states (UP and Uttarakhand, Bihar and Jharkhand,
 * Kerala and Lakshadweep ...) both are allowed here; the exact district is then confirmed by the PIN lookup
 * (pin-lookup.server.ts) when India Post's directory answers.
 */

export const INDIAN_STATES = [
  "Andaman and Nicobar Islands", "Andhra Pradesh", "Arunachal Pradesh", "Assam", "Bihar", "Chandigarh", "Chhattisgarh",
  "Dadra and Nagar Haveli and Daman and Diu", "Delhi", "Goa", "Gujarat", "Haryana", "Himachal Pradesh", "Jammu and Kashmir",
  "Jharkhand", "Karnataka", "Kerala", "Ladakh", "Lakshadweep", "Madhya Pradesh", "Maharashtra", "Manipur", "Meghalaya",
  "Mizoram", "Nagaland", "Odisha", "Puducherry", "Punjab", "Rajasthan", "Sikkim", "Tamil Nadu", "Telangana", "Tripura",
  "Uttar Pradesh", "Uttarakhand", "West Bengal",
] as const;
export type IndianState = (typeof INDIAN_STATES)[number];
export const isIndianState = (v: unknown): v is IndianState => typeof v === "string" && (INDIAN_STATES as readonly string[]).includes(v);

type S = IndianState;
/** Two-digit PIN prefixes. Three-digit entries below override them. */
const BY_2: Readonly<Record<string, readonly S[]>> = {
  "11": ["Delhi"], "12": ["Haryana"], "13": ["Haryana", "Punjab"], "14": ["Punjab"], "15": ["Punjab"], "16": ["Punjab", "Chandigarh"],
  "17": ["Himachal Pradesh"], "18": ["Jammu and Kashmir"], "19": ["Jammu and Kashmir", "Ladakh"],
  "20": ["Uttar Pradesh"], "21": ["Uttar Pradesh"], "22": ["Uttar Pradesh"], "23": ["Uttar Pradesh"], "24": ["Uttar Pradesh", "Uttarakhand"],
  "25": ["Uttar Pradesh"], "26": ["Uttar Pradesh", "Uttarakhand"], "27": ["Uttar Pradesh"], "28": ["Uttar Pradesh"],
  "30": ["Rajasthan"], "31": ["Rajasthan"], "32": ["Rajasthan"], "33": ["Rajasthan"], "34": ["Rajasthan"],
  "36": ["Gujarat"], "37": ["Gujarat"], "38": ["Gujarat"], "39": ["Gujarat"],
  "40": ["Maharashtra"], "41": ["Maharashtra"], "42": ["Maharashtra"], "43": ["Maharashtra"], "44": ["Maharashtra"],
  "45": ["Madhya Pradesh"], "46": ["Madhya Pradesh"], "47": ["Madhya Pradesh"], "48": ["Madhya Pradesh"], "49": ["Chhattisgarh"],
  "50": ["Telangana"], "51": ["Andhra Pradesh", "Telangana"], "52": ["Andhra Pradesh"], "53": ["Andhra Pradesh"],
  "56": ["Karnataka"], "57": ["Karnataka"], "58": ["Karnataka"], "59": ["Karnataka"],
  "60": ["Tamil Nadu", "Puducherry"], "61": ["Tamil Nadu"], "62": ["Tamil Nadu"], "63": ["Tamil Nadu"], "64": ["Tamil Nadu"],
  "67": ["Kerala", "Puducherry"], "68": ["Kerala", "Lakshadweep"], "69": ["Kerala"],
  "70": ["West Bengal"], "71": ["West Bengal"], "72": ["West Bengal"], "73": ["West Bengal", "Sikkim"], "74": ["West Bengal", "Andaman and Nicobar Islands"],
  "75": ["Odisha"], "76": ["Odisha"], "77": ["Odisha"], "78": ["Assam"],
  "80": ["Bihar"], "81": ["Bihar", "Jharkhand"], "82": ["Bihar", "Jharkhand"], "83": ["Jharkhand"], "84": ["Bihar"], "85": ["Bihar", "Jharkhand"],
};
const BY_3: Readonly<Record<string, readonly S[]>> = {
  "160": ["Chandigarh", "Punjab"], "194": ["Ladakh"], "396": ["Gujarat", "Dadra and Nagar Haveli and Daman and Diu"], "362": ["Gujarat", "Dadra and Nagar Haveli and Daman and Diu"],
  "403": ["Goa"], "605": ["Puducherry", "Tamil Nadu"], "607": ["Tamil Nadu", "Puducherry"], "609": ["Tamil Nadu", "Puducherry"], "673": ["Kerala", "Puducherry"],
  "682": ["Kerala", "Lakshadweep"], "737": ["Sikkim"], "744": ["Andaman and Nicobar Islands"],
  "790": ["Arunachal Pradesh"], "791": ["Arunachal Pradesh"], "792": ["Arunachal Pradesh"], "793": ["Meghalaya"], "794": ["Meghalaya"],
  "795": ["Manipur"], "796": ["Mizoram"], "797": ["Nagaland"], "798": ["Nagaland"], "799": ["Tripura"],
  "783": ["Assam"], "784": ["Assam"], "785": ["Assam"], "786": ["Assam"], "787": ["Assam"], "788": ["Assam"],
};

/** The states a PIN can belong to, or null if the PIN can't exist (wrong length, starts with 0, or an unused series). */
export function statesForPin(pin: string): readonly S[] | null {
  if (!/^[1-8]\d{5}$/.test(pin)) return null;
  return BY_3[pin.slice(0, 3)] ?? BY_2[pin.slice(0, 2)] ?? null;
}

export type PinCheck = { ok: true; pin: string; states: readonly S[] } | { ok: false; error: string };

export function checkIndianPin(raw: unknown, state?: string): PinCheck {
  const pin = typeof raw === "string" ? raw.replace(/\s/g, "") : "";
  if (!pin) return { ok: false, error: "Enter the 6-digit PIN code." };
  if (!/^\d{6}$/.test(pin)) return { ok: false, error: "A PIN code has 6 digits." };
  const states = statesForPin(pin);
  if (!states) return { ok: false, error: `${pin} isn't an Indian PIN code. Check it on your post or a utility bill.` };
  if (state && isIndianState(state) && !states.includes(state)) {
    return { ok: false, error: `PIN ${pin} belongs to ${states.join(" / ")}, not ${state}. Check the PIN or the state.` };
  }
  return { ok: true, pin, states };
}

/** Compare district names the way people write them: case, spaces, dots and "district" don't matter. */
export const sameDistrict = (a: string, b: string) => {
  const n = (x: string) => x.toLowerCase().replace(/\bdistrict\b/g, "").replace(/[^a-z]/g, "");
  return n(a) === n(b);
};
