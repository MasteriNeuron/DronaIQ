"use client";
import { useActionState, useId, useState, type ComponentType, type ReactNode } from "react";
import { useFormStatus } from "react-dom";
import { OTP_INPUT_PATTERN } from "@/lib/auth/otp-format";
import Link from "next/link";
import { ArrowRight, Building2, Eye, EyeOff, Lock, Mail, MailCheck, TriangleAlert, User, KeyRound, type LucideProps } from "lucide-react";
import {
  passwordLoginAction, requestLoginOtpAction, verifyLoginOtpAction, signupAction, verifySignupAction, resendSignupAction,
  forgotPasswordAction, verifyResetCodeAction, resetPasswordAction, type AuthState,
} from "@/app/(auth)/actions";
import { checkEmail } from "@/lib/forms/email";
import { checkPersonName, checkSchoolName } from "@/lib/forms/name";
import { PhoneField } from "@/components/forms/PhoneField";

type Icon = ComponentType<LucideProps>;
const inputCls = "dq-neu-input block w-full rounded-full py-3 pl-12 pr-4 text-[15px] text-dq-navy placeholder:text-dq-charcoal/45 focus:outline-none focus:ring-2 focus:ring-dq-saffron/50";

function Submit({ children }: { children: ReactNode }) {
  const { pending } = useFormStatus();
  return (
    <button type="submit" disabled={pending} className="dq-neu-btn dq-sheen relative flex w-full items-center justify-center rounded-full py-3.5 pl-6 pr-14 text-base font-bold text-white">
      {pending ? "Please wait…" : children}
      <span className="absolute right-2 top-1/2 grid h-9 w-9 -translate-y-1/2 place-items-center rounded-full bg-white/20"><ArrowRight className="h-5 w-5" /></span>
    </button>
  );
}

/**
 * A labelled input with an icon. `check` runs when the field loses focus (the same rule the server applies), so a
 * mistake shows next to the field before the form is sent; `error` is the server's answer for this field.
 */
function Field({ label, icon: I, hint, name, type = "text", error, check, ...rest }: { label: string; icon: Icon; hint?: string; name: string; type?: string; error?: string; check?: (v: string) => string | null } & Omit<React.InputHTMLAttributes<HTMLInputElement>, "name" | "type">) {
  const id = useId();
  const [local, setLocal] = useState<string | null>(null);
  const shown = local ?? error;
  return (
    <div>
      <label htmlFor={id} className="ml-4 block text-sm font-semibold text-dq-navy">{label}</label>
      <div className="relative mt-1.5">
        <I className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-dq-navy/55" aria-hidden />
        <input id={id} name={name} type={type} className={inputCls} aria-invalid={Boolean(shown)} aria-describedby={shown || hint ? `${id}-note` : undefined}
          onBlur={check ? (e) => setLocal(e.target.value.trim() ? check(e.target.value) : null) : undefined}
          onInput={check && local ? () => setLocal(null) : undefined} {...rest} />
      </div>
      {shown ? <p id={`${id}-note`} className="ml-4 mt-1 text-xs font-medium text-red-700">{shown}</p> : hint ? <p id={`${id}-note`} className="mt-1 text-xs text-dq-navy/55">{hint}</p> : null}
    </div>
  );
}

const phoneStyles = { input: "dq-neu-input block w-full rounded-full py-3 px-4 text-[15px] text-dq-navy placeholder:text-dq-charcoal/45 focus:outline-none focus:ring-2 focus:ring-dq-saffron/50", label: "ml-4 mb-1.5 block text-sm font-semibold text-dq-navy", error: "ml-4 mt-1 text-xs font-medium text-red-700" };
const emailRule = (v: string) => { const r = checkEmail(v); return r.ok ? null : r.error; };
const nameRule = (v: string) => { const r = checkPersonName(v); return r.ok ? null : r.error; };
const schoolRule = (v: string) => { const r = checkSchoolName(v); return r.ok ? null : r.error; };

function strength(pw: string): number {
  let n = 0;
  if (pw.length >= 10) n++;
  if (/[a-z]/.test(pw) && /[A-Z]/.test(pw)) n++;
  if (/[0-9]/.test(pw)) n++;
  if (/[^A-Za-z0-9]/.test(pw)) n++;
  return n;
}
const METER = ["bg-red-400", "bg-orange-400", "bg-yellow-400", "bg-dq-green"] as const;
const LABEL = ["Too weak", "Weak", "Good", "Strong"] as const;

function PasswordField({ label, name = "password", autoComplete, meter, capsHint }: { label: string; name?: string; autoComplete: string; meter?: boolean; capsHint?: boolean }) {
  const id = useId();
  const [show, setShow] = useState(false);
  const [pw, setPw] = useState("");
  const [caps, setCaps] = useState(false);
  const score = strength(pw);
  return (
    <div>
      <label htmlFor={id} className="ml-4 block text-sm font-semibold text-dq-navy">{label}</label>
      <div className="relative mt-1.5">
        <Lock className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-dq-navy/55" aria-hidden />
        <input id={id} name={name} type={show ? "text" : "password"} required autoComplete={autoComplete} minLength={meter ? 10 : undefined}
          className={`${inputCls} pr-12`} onChange={(e) => setPw(e.target.value)}
          onKeyUp={capsHint ? (e) => setCaps(e.getModifierState("CapsLock")) : undefined} onBlur={() => setCaps(false)} />
        <button type="button" onClick={() => setShow((v) => !v)} aria-label={show ? "Hide password" : "Show password"} aria-pressed={show}
          className="absolute right-3 top-1/2 grid h-8 w-8 -translate-y-1/2 place-items-center rounded-full text-dq-navy/55 transition-colors hover:bg-dq-navy/5 hover:text-dq-navy">
          {show ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
        </button>
      </div>
      {capsHint && caps ? <p role="status" className="mt-1.5 inline-flex items-center gap-1.5 text-xs font-medium text-amber-700"><TriangleAlert className="h-3.5 w-3.5" />Caps Lock is on</p> : null}
      {meter ? (
        <div className="mt-2" aria-live="polite">
          <div className="flex gap-1.5" aria-hidden>
            {[0, 1, 2, 3].map((i) => (<span key={i} className={`dq-strength-bar h-1.5 flex-1 rounded-full ${pw && i < score ? METER[Math.max(score - 1, 0)] : "bg-dq-navy/10"}`} />))}
          </div>
          <p className="mt-1 text-xs text-dq-navy/55">{pw ? `${LABEL[Math.max(score - 1, 0)]}. ` : ""}10+ characters with upper and lower case, a number and a symbol.</p>
        </div>
      ) : null}
    </div>
  );
}

function Msg({ s }: { s: AuthState }) {
  return s.message ? <p role={s.ok ? "status" : "alert"} className={`rounded-2xl px-4 py-3 text-sm ${s.ok ? "bg-dq-green-soft text-dq-green" : "bg-red-50 text-red-700"}`}>{s.message}</p> : null;
}

function CodeForm({ action, email, next, label }: { action: (p: AuthState, f: FormData) => Promise<AuthState>; email: string; next?: string; label: string }) {
  const [s, run] = useActionState(action, { email });
  return (
    <form action={run} className="space-y-4">
      <input type="hidden" name="email" value={email} />
      {next ? <input type="hidden" name="next" value={next} /> : null}
      <Field label="Code from your email" icon={KeyRound} name="code" inputMode="numeric" autoComplete="one-time-code" pattern={OTP_INPUT_PATTERN} minLength={6} maxLength={8} required hint={`Sent to ${email}`} />
      <Msg s={s} />
      <Submit>{label}</Submit>
    </form>
  );
}

/** "Continue with Google": a plain link to the server route that starts Supabase's Google OAuth (never prefetched). */
function GoogleButton({ next, label }: { next?: string; label: string }) {
  const href = next ? `/auth/google?next=${encodeURIComponent(next)}` : "/auth/google";
  return (
    <a href={href} className="dq-neu-raised flex w-full items-center justify-center gap-3 rounded-full px-6 py-3 text-[15px] font-semibold text-dq-navy transition-transform hover:-translate-y-px focus:outline-none focus-visible:ring-2 focus-visible:ring-dq-saffron/50">
      <svg viewBox="0 0 48 48" className="h-5 w-5 shrink-0" aria-hidden>
        <path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z" />
        <path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />
        <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z" />
        <path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z" />
      </svg>
      {label}
    </a>
  );
}

function OrDivider({ text }: { text: string }) {
  return (
    <div className="flex items-center gap-3 text-xs font-semibold uppercase tracking-[0.16em] text-dq-charcoal/50" role="separator" aria-label={text}>
      <span className="h-px flex-1 bg-dq-navy/10" aria-hidden />{text}<span className="h-px flex-1 bg-dq-navy/10" aria-hidden />
    </div>
  );
}

export function LoginPanel({ next }: { next?: string }) {
  const [mode, setMode] = useState<"password" | "otp">("password");
  const [pw, runPw] = useActionState(passwordLoginAction, {});
  const [otp, runOtp] = useActionState(requestLoginOtpAction, {});
  const tab = (m: "password" | "otp", text: string) => (
    <button type="button" role="tab" aria-selected={mode === m} onClick={() => setMode(m)}
      className={`flex-1 rounded-full px-3 py-2.5 text-sm font-semibold transition-all ${mode === m ? "dq-neu-raised text-dq-navy" : "text-dq-charcoal/60 hover:text-dq-navy"}`}>{text}</button>
  );
  return (
    <div className="space-y-4">
      <GoogleButton next={next} label="Continue with Google" />
      <OrDivider text="or with email" />
      <div role="tablist" aria-label="Sign-in method" className="dq-neu-input flex gap-1 rounded-full p-1.5">{tab("password", "Password")}{tab("otp", "Email code")}</div>
      {mode === "password" ? (
        <form action={runPw} className="space-y-4">
          {next ? <input type="hidden" name="next" value={next} /> : null}
          <Field label="Work email" icon={Mail} name="email" type="email" required autoComplete="username" placeholder="you@school.edu.in" />
          <PasswordField label="Password" autoComplete="current-password" capsHint />
          <Msg s={pw} />
          <Submit>Sign in</Submit>
          <p className="text-right text-sm"><Link href="/forgot-password" className="font-medium text-dq-navy underline decoration-dq-saffron underline-offset-4">Forgot password?</Link></p>
        </form>
      ) : otp.step === "code" && otp.email ? (
        <CodeForm action={verifyLoginOtpAction} email={otp.email} next={next} label="Verify and sign in" />
      ) : (
        <form action={runOtp} className="space-y-4">
          <Field label="Work email" icon={Mail} name="email" type="email" required autoComplete="email" placeholder="you@school.edu.in" />
          <Msg s={otp} />
          <Submit>Email me a code</Submit>
        </form>
      )}
    </div>
  );
}

/** "Didn't get it?" under a code form: sends a fresh code to the same address. */
function Resend({ action, email }: { action: (p: AuthState, f: FormData) => Promise<AuthState>; email: string }) {
  const [s, run] = useActionState(action, {});
  return (
    <form action={run} className="text-center text-sm text-dq-navy/70">
      <input type="hidden" name="email" value={email} />
      No email? Check spam, or <button type="submit" className="font-semibold text-dq-navy underline decoration-dq-saffron underline-offset-4">send a new code</button>.
      {s.message ? <span role="status" className="mt-1 block text-xs">{s.message}</span> : null}
    </form>
  );
}

function CodeStep({ title, email, children }: { title: string; email: string; children: ReactNode }) {
  return (
    <div className="space-y-4">
      <div className="space-y-2 text-sm text-dq-navy/75">
        <span className="grid h-12 w-12 place-items-center rounded-full bg-dq-green-soft text-dq-green"><MailCheck className="h-6 w-6" /></span>
        <p className="text-lg font-bold text-dq-navy">{title}</p>
        <p>We sent a code to <strong className="text-dq-navy">{email}</strong>. It expires in 10 minutes.</p>
      </div>
      {children}
    </div>
  );
}

export function SignupPanel() {
  const [s, run] = useActionState(signupAction, {});
  if (s.step === "code" && s.email) {
    return (
      <CodeStep title="Verify your email" email={s.email}>
        <CodeForm action={verifySignupAction} email={s.email} label="Verify and continue" />
        <Resend action={resendSignupAction} email={s.email} />
      </CodeStep>
    );
  }
  const fe = s.fields ?? {};
  return (
    <div className="space-y-4">
    <GoogleButton label="Sign up with Google" />
    <OrDivider text="or with email" />
    <form action={run} className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2">
      <Field label="Full name" icon={User} name="fullName" required autoComplete="name" check={nameRule} error={fe.fullName} />
      <Field label="Work email" icon={Mail} name="email" type="email" required autoComplete="email" placeholder="you@school.edu.in" check={emailRule} error={fe.email} />
      <PhoneField styles={phoneStyles} error={fe.phone} />
      <Field label="School name" icon={Building2} name="schoolName" required check={schoolRule} error={fe.schoolName} />
      </div>
      <PasswordField label="Password" autoComplete="new-password" meter />
      <Msg s={s} />
      <Submit>Create account</Submit>
    </form>
    </div>
  );
}

export function ForgotForm() {
  const [s, run] = useActionState(forgotPasswordAction, {});
  if (s.step === "code" && s.email) {
    return (
      <CodeStep title="Check your email" email={s.email}>
        <CodeForm action={verifyResetCodeAction} email={s.email} label="Continue to a new password" />
        <Resend action={forgotPasswordAction} email={s.email} />
      </CodeStep>
    );
  }
  return (
    <form action={run} className="space-y-4">
      <Field label="Work email" icon={Mail} name="email" type="email" required autoComplete="email" placeholder="you@school.edu.in" />
      <Msg s={s} />
      <Submit>Email me a reset code</Submit>
    </form>
  );
}

export function ResetForm() {
  const [s, run] = useActionState(resetPasswordAction, {});
  return (
    <form action={run} className="space-y-4">
      <PasswordField label="New password" autoComplete="new-password" meter />
      <PasswordField label="Confirm new password" name="confirm" autoComplete="new-password" />
      <Msg s={s} />
      <Submit>Update password</Submit>
    </form>
  );
}
