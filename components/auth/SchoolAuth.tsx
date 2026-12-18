"use client";
import { useActionState, useId, useState, type ReactNode } from "react";
import { useFormStatus } from "react-dom";
import { ArrowRight, Eye, EyeOff, Lock, Mail, TriangleAlert } from "lucide-react";
import type { AuthState } from "@/app/(auth)/actions";
import { schoolForgotAction, schoolLoginAction, schoolResetAction } from "@/app/sites/[tenantSlug]/login/actions";
import raw from "./school-auth.module.css";

/**
 * The forms of a school's own sign-in pages, drawn in the school's colours (the page sets them as CSS variables).
 * Email and password only (no social or one-time-code sign-in), and nothing that names the platform.
 */
const s = raw as Record<string, string>;

function Submit({ children }: { children: ReactNode }) {
  const { pending } = useFormStatus();
  return <button type="submit" disabled={pending} className={s.btn}>{pending ? "Please wait…" : children}<span className={s.arrow} aria-hidden><ArrowRight /></span></button>;
}

function Msg({ st }: { st: AuthState }) {
  return st.message ? <p role={st.ok ? "status" : "alert"} className={st.ok ? s.ok : s.err}>{st.message}</p> : null;
}

function EmailField({ value }: { value?: string }) {
  const id = useId();
  return (
    <div className={s.field}>
      <label htmlFor={id}>Email</label>
      <div className={s.box}><Mail aria-hidden className={s.ico} /><input id={id} name="email" type="email" required maxLength={254} autoComplete="email" defaultValue={value} placeholder="you@example.com" /></div>
    </div>
  );
}

function strength(pw: string): number {
  return [pw.length >= 10, /[a-z]/.test(pw) && /[A-Z]/.test(pw), /\d/.test(pw), /[^A-Za-z0-9]/.test(pw)].filter(Boolean).length;
}
const LABEL = ["Too weak", "Weak", "Good", "Strong"] as const;

function PasswordField({ label, name = "password", autoComplete, meter }: { label: string; name?: string; autoComplete: string; meter?: boolean }) {
  const id = useId();
  const [show, setShow] = useState(false);
  const [pw, setPw] = useState("");
  const [caps, setCaps] = useState(false);
  const score = strength(pw);
  return (
    <div className={s.field}>
      <label htmlFor={id}>{label}</label>
      <div className={s.box}>
        <Lock aria-hidden className={s.ico} />
        <input id={id} name={name} type={show ? "text" : "password"} required maxLength={200} minLength={meter ? 10 : undefined} autoComplete={autoComplete}
          onChange={(e) => setPw(e.target.value)} onKeyUp={(e) => setCaps(e.getModifierState("CapsLock"))} onBlur={() => setCaps(false)} />
        <button type="button" className={s.eye} onClick={() => setShow((v) => !v)} aria-label={show ? "Hide password" : "Show password"} aria-pressed={show}>
          {show ? <EyeOff aria-hidden /> : <Eye aria-hidden />}
        </button>
      </div>
      {caps ? <p role="status" className={s.caps}><TriangleAlert aria-hidden />Caps Lock is on</p> : null}
      {meter ? (
        <div aria-live="polite">
          <div className={s.meter} data-score={pw ? score : 0} aria-hidden><i /><i /><i /><i /></div>
          <p className={s.hint}>{pw ? `${LABEL[Math.max(score - 1, 0)]}. ` : ""}At least 10 characters, with upper and lower case letters, a number and a symbol.</p>
        </div>
      ) : null}
    </div>
  );
}

export function SchoolLoginForm({ school, next, base }: { school: string; next?: string; base: string }) {
  const [st, run] = useActionState(schoolLoginAction, {});
  return (
    <form action={run} className={s.form} noValidate={false}>
      <input type="hidden" name="school" value={school} />
      {next ? <input type="hidden" name="next" value={next} /> : null}
      <EmailField />
      <PasswordField label="Password" autoComplete="current-password" />
      <div className={s.row}><a href={`${base}/forgot-password`} className={s.link}>Forgot password?</a></div>
      <Msg st={st} />
      <Submit>Sign in</Submit>
    </form>
  );
}

export function SchoolForgotForm({ school, base }: { school: string; base: string }) {
  const [st, run] = useActionState(schoolForgotAction, {});
  if (st.ok && st.step === "sent") {
    return (
      <div className={s.form}>
        <Msg st={st} />
        <p className={s.hint}>Open the link in the email we sent to {st.email}. It works on any device and expires in 10 minutes.</p>
        <div className={s.row}><a href={`${base}/forgot-password`} className={s.link}>Use a different email</a></div>
      </div>
    );
  }
  return (
    <form action={run} className={s.form}>
      <input type="hidden" name="school" value={school} />
      <EmailField value={st.email} />
      <Msg st={st} />
      <Submit>Send reset link</Submit>
      <div className={s.row}><a href={`${base}/login`} className={s.link}>Back to sign in</a></div>
    </form>
  );
}

export function SchoolResetForm({ school }: { school: string }) {
  const [st, run] = useActionState(schoolResetAction, {});
  return (
    <form action={run} className={s.form}>
      <input type="hidden" name="school" value={school} />
      <PasswordField label="New password" autoComplete="new-password" meter />
      <PasswordField label="Type it again" name="confirm" autoComplete="new-password" />
      <Msg st={st} />
      <Submit>Save password and sign in</Submit>
    </form>
  );
}
