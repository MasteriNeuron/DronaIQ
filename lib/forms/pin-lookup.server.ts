import "server-only";
import { statesForPin, type IndianState, INDIAN_STATES, sameDistrict } from "./india-pin";

/**
 * PIN to district and state, from India Post's public PIN directory (api.postalpincode.in). Answers are cached for a
 * day. If the directory is slow or down, the result says so (verified: false) and callers fall back to the offline
 * state check in india-pin.ts, so a form never stalls because a third-party service is down.
 */
export type PinInfo =
  | { found: true; verified: true; pin: string; state: IndianState; districts: string[]; places: string[] }
  | { found: true; verified: false; pin: string; states: readonly IndianState[] }
  | { found: false; pin: string };

const TTL_MS = 24 * 60 * 60_000;
const cache = new Map<string, { v: PinInfo; at: number }>();

type PostOffice = { Name?: string; District?: string; State?: string };

/** India Post spells a few states differently from the list we show. */
function normaliseState(s: string): IndianState | null {
  const t = s.trim().toLowerCase().replace(/&/g, "and").replace(/\s+/g, " ");
  const alias: Record<string, IndianState> = {
    "andaman & nicobar islands": "Andaman and Nicobar Islands", "andaman and nicobar island": "Andaman and Nicobar Islands",
    "dadra and nagar haveli": "Dadra and Nagar Haveli and Daman and Diu", "daman and diu": "Dadra and Nagar Haveli and Daman and Diu",
    "the dadra and nagar haveli and daman and diu": "Dadra and Nagar Haveli and Daman and Diu", "pondicherry": "Puducherry",
    "orissa": "Odisha", "uttaranchal": "Uttarakhand", "new delhi": "Delhi", "nct of delhi": "Delhi", "jammu & kashmir": "Jammu and Kashmir",
  };
  return alias[t] ?? (INDIAN_STATES.find((x) => x.toLowerCase() === t) ?? null);
}

export async function lookupPin(pin: string): Promise<PinInfo> {
  const states = statesForPin(pin);
  if (!states) return { found: false, pin };
  const hit = cache.get(pin);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.v;
  try {
    const res = await fetch(`https://api.postalpincode.in/pincode/${pin}`, { signal: AbortSignal.timeout(3500), cache: "no-store" });
    if (!res.ok) throw new Error(`status ${res.status}`);
    const body = (await res.json()) as Array<{ Status?: string; PostOffice?: PostOffice[] | null }>;
    const offices = body?.[0]?.Status === "Success" ? body[0]?.PostOffice ?? [] : [];
    let v: PinInfo;
    if (!offices.length) v = { found: false, pin };
    else {
      const state = normaliseState(offices[0]?.State ?? "") ?? (states[0] as IndianState);
      const districts = [...new Set(offices.map((o) => (o.District ?? "").trim()).filter(Boolean))];
      const places = [...new Set(offices.map((o) => (o.Name ?? "").trim()).filter(Boolean))].slice(0, 40);
      v = { found: true, verified: true, pin, state, districts, places };
    }
    if (cache.size > 20000) cache.clear();
    cache.set(pin, { v, at: Date.now() });
    return v;
  } catch {
    return { found: true, verified: false, pin, states };
  }
}

export type AddressCheck = { ok: true; state: IndianState; district: string; pin: string } | { ok: false; field: "pin" | "state" | "district"; error: string };

/** The final server-side check for an Indian address: PIN real, PIN in the chosen state, district matching the PIN. */
export async function checkIndianAddress(input: { pin: unknown; state: unknown; district: unknown }): Promise<AddressCheck> {
  const pin = typeof input.pin === "string" ? input.pin.replace(/\s/g, "") : "";
  const district = typeof input.district === "string" ? input.district.replace(/\s+/g, " ").trim() : "";
  const stateRaw = typeof input.state === "string" ? input.state.trim() : "";
  if (!/^\d{6}$/.test(pin)) return { ok: false, field: "pin", error: "Enter the 6-digit PIN code." };
  const state = normaliseState(stateRaw);
  if (!state) return { ok: false, field: "state", error: "Choose the state." };
  const offline = statesForPin(pin);
  if (!offline) return { ok: false, field: "pin", error: `${pin} isn't an Indian PIN code.` };
  if (!offline.includes(state)) return { ok: false, field: "pin", error: `PIN ${pin} belongs to ${offline.join(" / ")}, not ${state}.` };
  if (district.length < 2) return { ok: false, field: "district", error: "Choose the district." };
  const info = await lookupPin(pin);
  if (!info.found) return { ok: false, field: "pin", error: `India Post has no PIN ${pin}. Check it on your post or a utility bill.` };
  if (info.verified) {
    if (info.state !== state) return { ok: false, field: "state", error: `PIN ${pin} is in ${info.state}, not ${state}.` };
    if (!info.districts.some((d) => sameDistrict(d, district))) {
      return { ok: false, field: "district", error: `PIN ${pin} is in ${info.districts.join(" / ")} district, not ${district}.` };
    }
    return { ok: true, state, district: info.districts.find((d) => sameDistrict(d, district)) ?? district, pin };
  }
  return { ok: true, state, district, pin }; // directory unreachable: the offline state check above has passed
}
