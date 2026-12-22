"use client";

import { useId, useRef, useState } from "react";
import { INDIAN_STATES, checkIndianPin, sameDistrict, statesForPin } from "@/lib/forms/india-pin";
import type { FieldStyle } from "./PhoneField";

type Lookup =
  | { found: true; verified: true; state: string; districts: string[]; places: string[] }
  | { found: true; verified: false; states: string[] }
  | { found: false };

export type IndiaAddress = { pin: string; state: string; district: string };

/**
 * PIN first: the PIN fills in the state and district from India Post's directory, so the three always agree. Changing
 * the state or district to one that doesn't match the PIN shows why at once. Posts `pin`, `state` and `district`
 * (names can be changed with the props); the server checks them again with checkIndianAddress.
 */
export function IndiaAddressFields({
  styles, value, onChange, errors = {}, names = { pin: "pin", state: "state", district: "district" },
}: {
  styles: FieldStyle; value?: IndiaAddress; onChange?: (v: IndiaAddress) => void;
  errors?: Partial<Record<keyof IndiaAddress, string>>; names?: Record<keyof IndiaAddress, string>;
}) {
  const id = useId();
  const [own, setOwn] = useState<IndiaAddress>({ pin: "", state: "", district: "" });
  const cur = value ?? own;
  const [found, setFound] = useState<Lookup | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<Partial<Record<keyof IndiaAddress, string>>>({});
  const asked = useRef("");
  const set = (v: IndiaAddress) => { setOwn(v); onChange?.(v); };

  const lookup = async (pin: string, base: IndiaAddress) => {
    asked.current = pin;
    setBusy(true);
    try {
      const r = await fetch(`/api/geo/pin/${pin}`);
      const d = (await r.json()) as Lookup;
      if (asked.current !== pin) return;
      setFound(d);
      if (!d.found) return setErr({ pin: `India Post has no PIN ${pin}. Check it on your post or a utility bill.` });
      if (d.verified) {
        const district = d.districts.find((x) => base.district && sameDistrict(x, base.district)) ?? (d.districts.length === 1 ? d.districts[0] ?? "" : "");
        set({ pin, state: d.state, district });
        setErr({});
      } else if (base.state && !d.states.includes(base.state)) {
        set({ ...base, pin, state: d.states.length === 1 ? d.states[0] ?? "" : "" });
      }
    } catch {
      if (asked.current === pin) setFound(null);
    } finally {
      if (asked.current === pin) setBusy(false);
    }
  };

  const onPin = (raw: string) => {
    const pin = raw.replace(/\D/g, "").slice(0, 6);
    const next = { ...cur, pin };
    set(next);
    setErr({});
    if (pin.length < 6) { setFound(null); asked.current = ""; return; }
    const c = checkIndianPin(pin);
    if (!c.ok) { setFound(null); return setErr({ pin: c.error }); }
    void lookup(pin, next);
  };

  const onState = (state: string) => {
    set({ ...cur, state, district: found?.found && found.verified && found.state === state ? cur.district : "" });
    const allowed = cur.pin.length === 6 ? statesForPin(cur.pin) : null;
    if (allowed && state && !allowed.includes(state as never)) setErr({ state: `PIN ${cur.pin} is in ${allowed.join(" / ")}, not ${state}.` });
    else if (found?.found && found.verified && state && found.state !== state) setErr({ state: `PIN ${cur.pin} is in ${found.state}, not ${state}.` });
    else setErr({});
  };

  const districtOptions = found?.found && found.verified ? found.districts : null;
  const shown = { ...err, ...errors };
  const errCls = styles.error ?? "mt-1 text-xs text-red-700";

  return (
    <div className="grid gap-3 sm:grid-cols-3">
      <div>
        <label className={styles.label} htmlFor={`${id}-pin`}>PIN code</label>
        <input
          id={`${id}-pin`} name={names.pin} inputMode="numeric" autoComplete="postal-code" required maxLength={6} placeholder="282001"
          value={cur.pin} onChange={(e) => onPin(e.target.value)} aria-invalid={Boolean(shown.pin)} aria-describedby={`${id}-pin-note`}
          className={styles.input}
        />
        <p id={`${id}-pin-note`} className={shown.pin ? errCls : styles.hint ?? "mt-1 text-xs text-dq-charcoal/70"} aria-live="polite">
          {shown.pin ?? (busy ? "Looking up the PIN…" : found?.found && found.verified ? `${found.places.slice(0, 2).join(", ")}${found.places.length > 2 ? " …" : ""}` : "State and district fill in from the PIN.")}
        </p>
      </div>
      <div>
        <label className={styles.label} htmlFor={`${id}-state`}>State</label>
        <select id={`${id}-state`} name={names.state} required value={cur.state} onChange={(e) => onState(e.target.value)} aria-invalid={Boolean(shown.state)} className={styles.input}>
          <option value="">Choose…</option>
          {INDIAN_STATES.map((s) => <option key={s} value={s}>{s}</option>)}
        </select>
        {shown.state ? <p className={errCls}>{shown.state}</p> : null}
      </div>
      <div>
        <label className={styles.label} htmlFor={`${id}-district`}>District</label>
        {districtOptions ? (
          <select id={`${id}-district`} name={names.district} required value={cur.district} onChange={(e) => { set({ ...cur, district: e.target.value }); setErr({}); }} aria-invalid={Boolean(shown.district)} className={styles.input}>
            {districtOptions.length > 1 ? <option value="">Choose…</option> : null}
            {districtOptions.map((d) => <option key={d} value={d}>{d}</option>)}
          </select>
        ) : (
          <input
            id={`${id}-district`} name={names.district} required autoComplete="address-level2" placeholder={cur.pin.length === 6 ? "District" : "Enter the PIN first"}
            value={cur.district} onChange={(e) => set({ ...cur, district: e.target.value })} aria-invalid={Boolean(shown.district)} className={styles.input}
          />
        )}
        {shown.district ? <p className={errCls}>{shown.district}</p> : null}
      </div>
    </div>
  );
}
