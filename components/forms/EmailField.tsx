"use client";

import { useId, useState } from "react";
import { checkEmail } from "@/lib/forms/email";
import type { FieldStyle } from "./PhoneField";

/**
 * Email with the same checks the server makes, shown when the field loses focus: a mistyped provider offers a
 * one-tap fix ("Did you mean …@gmail.com?"), throwaway inboxes and placeholders are refused. Whether a school's own
 * domain receives mail is checked on the server when the form is sent.
 */
export function EmailField({
  name = "email", label = "Email", styles, value, onChange, error, required = true, placeholder = "you@gmail.com", autoComplete = "email", hint,
}: {
  name?: string; label?: string; styles: FieldStyle; required?: boolean; placeholder?: string; autoComplete?: string; hint?: string;
  value?: string; onChange?: (v: string) => void; error?: string;
}) {
  const id = useId();
  const [own, setOwn] = useState("");
  const cur = value ?? own;
  const [err, setErr] = useState<{ text: string; fix?: string } | null>(null);
  const set = (v: string) => { setOwn(v); onChange?.(v); };
  const shown = error ? { text: error } : err;

  const blur = () => {
    if (!cur.trim()) return setErr(null);
    const r = checkEmail(cur);
    setErr(r.ok ? null : { text: r.error, fix: r.suggestion });
  };

  return (
    <div>
      <label className={styles.label} htmlFor={id}>{label}</label>
      <input
        id={id} name={name} type="email" inputMode="email" autoComplete={autoComplete} required={required} placeholder={placeholder}
        value={cur} maxLength={254} spellCheck={false} autoCapitalize="none"
        onChange={(e) => { set(e.target.value); if (err) setErr(null); }}
        onBlur={blur} aria-invalid={Boolean(shown)} aria-describedby={shown ? `${id}-err` : hint ? `${id}-hint` : undefined}
        className={styles.input}
      />
      {shown ? (
        <p id={`${id}-err`} className={styles.error ?? "mt-1 text-xs text-red-700"}>
          {shown.text}{" "}
          {"fix" in shown && shown.fix ? (
            <button type="button" className="font-semibold underline underline-offset-2" onClick={() => { set(shown.fix!); setErr(null); }}>Use it</button>
          ) : null}
        </p>
      ) : hint ? <p id={`${id}-hint`} className={styles.hint ?? "mt-1 text-xs text-dq-charcoal/70"}>{hint}</p> : null}
    </div>
  );
}
