"use client";

import { useId, useState } from "react";
import { PHONE_COUNTRIES, checkPhone, phoneCountry, type CountryCode } from "@/lib/forms/phone";

export type FieldStyle = { input: string; label: string; error?: string; hint?: string };

/**
 * Mobile number with a country flag. The flag sets the dial code and the digit rules; the number is checked when the
 * field loses focus, and a number pasted with its own +code switches the flag. Posts `<name>` (the typed number) and
 * `<name>Country` (IN, AE ...); the server checks both again with checkPhone.
 */
export function PhoneField({
  name = "phone", label = "Mobile / WhatsApp", styles, value, country, onChange, error, required = true, autoFocus,
}: {
  name?: string; label?: string; styles: FieldStyle; required?: boolean; autoFocus?: boolean;
  value?: string; country?: CountryCode; onChange?: (v: { phone: string; country: CountryCode }) => void; error?: string;
}) {
  const id = useId();
  const [own, setOwn] = useState({ phone: "", country: "IN" as CountryCode });
  const cur = { phone: value ?? own.phone, country: country ?? own.country };
  const [err, setErr] = useState<string | null>(null);
  const set = (v: { phone: string; country: CountryCode }) => { setOwn(v); onChange?.(v); };
  const c = phoneCountry(cur.country);
  const shown = error ?? err;

  const blur = () => {
    if (!cur.phone.trim()) return setErr(null);
    const r = checkPhone(cur.phone, cur.country);
    if (!r.ok) return setErr(r.error);
    setErr(null);
    if (r.country !== cur.country) set({ phone: r.national, country: r.country });
  };

  return (
    <div>
      <label className={styles.label} htmlFor={id}>{label}</label>
      <div className="flex gap-2">
        {/* fixed-width wrappers: the shared input classes carry w-full, which would otherwise win over a width set here */}
        <div className="w-[7.25rem] shrink-0">
          <select
            name={`${name}Country`} aria-label="Country code" value={cur.country}
            onChange={(e) => { set({ ...cur, country: e.target.value as CountryCode }); setErr(null); }}
            className={`${styles.input} pr-1`}
          >
            {PHONE_COUNTRIES.map((x) => <option key={x.code} value={x.code}>{x.flag} +{x.dial}</option>)}
          </select>
        </div>
        <div className="min-w-0 flex-1">
        <input
          id={id} name={name} type="tel" inputMode="tel" autoComplete="tel-national" required={required} autoFocus={autoFocus}
          placeholder={c.example} value={cur.phone} maxLength={18}
          onChange={(e) => { set({ ...cur, phone: e.target.value }); if (err) setErr(null); }}
          onBlur={blur} aria-invalid={Boolean(shown)} aria-describedby={shown ? `${id}-err` : undefined}
          className={styles.input}
        />
        </div>
      </div>
      {shown ? <p id={`${id}-err`} className={styles.error ?? "mt-1 text-xs text-red-700"}>{shown}</p> : null}
    </div>
  );
}
