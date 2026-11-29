"use client";
import { useActionState, useId, useState, type ComponentType, type ReactNode } from "react";
import { useFormStatus } from "react-dom";
import Link from "next/link";
import { ArrowRight, Building2, Eye, EyeOff, Lock, Mail, MailCheck, Phone, TriangleAlert, User, KeyRound, type LucideProps } from "lucide-react";
import {
  passwordLoginAction, requestLoginOtpAction, verifyLoginOtpAction, signupAction,
  forgotPasswordAction, resetPasswordAction, type AuthState,
} from "@/app/(auth)/actions";

type Icon = ComponentType<LucideProps>;
const inputCls = "dq-neu-input block w-full rounded-full py-3.5 pl-12 pr-4 text-[15px] text-dq-navy placeholder:text-dq-charcoal/45 focus:outline-none focus:ring-2 focus:ring-dq-saffron/50";

function Submit({ children }: { children: ReactNode }) {
  const { pending } = useFormStatus();
  return (
    <button type="submit" disabled={pending} className="dq-neu-btn dq-sheen relative flex w-full items-center justify-center rounded-full py-4 pl-6 pr-16 text-lg font-bold text-white">
      {pending ? "Please wait…" : children}
      <span className="absolute right-2 top-1/2 grid h-11 w-11 -translate-y-1/2 place-items-center rounded-full bg-white/20"><ArrowRight className="h-5 w-5" /></span>
    </button>
  );
}

function Field({ label, icon: I, hint, name, type = "text", ...rest }: { label: string; icon: Icon; hint?: string; name: string; type?: string } & Omit<React.InputHTMLAttributes<HTMLInputElement>, "name" | "type">) {
  const id = useId();
  return (
    <div>
      <label htmlFor={id} className="ml-4 block text-sm font-semibold text-dq-navy">{label}</label>
      <div className="relative mt-1.5">
        <I className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-dq-navy/55" aria-hidden />
        <input id={id} name={name} type={type} className={inputCls} {...rest} />
      </div>
      {hint ? <p className="mt-1 text-xs text-dq-navy/55">{hint}</p> : null}
    </div>
  );
}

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
    <form action={run} className="space-y-5">
      <input type="hidden" name="email" value={email} />
      {next ? <input type="hidden" name="next" value={next} /> : null}
      <Field label="6-digit code" icon={KeyRound} name="code" inputMode="numeric" autoComplete="one-time-code" pattern="\d{6}" maxLength={6} required hint={`Sent to ${email}`} />
      <Msg s={s} />
      <Submit>{label}</Submit>
    </form>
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
    <div className="space-y-5">
      <div role="tablist" aria-label="Sign-in method" className="dq-neu-input flex gap-1 rounded-full p-1.5">{tab("password", "Password")}{tab("otp", "Email code")}</div>
      {mode === "password" ? (
        <form action={runPw} className="space-y-5">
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
        <form action={runOtp} className="space-y-5">
          <Field label="Work email" icon={Mail} name="email" type="email" required autoComplete="email" placeholder="you@school.edu.in" />
          <Msg s={otp} />
          <Submit>Email me a 6-digit code</Submit>
        </form>
      )}
    </div>
  );
}

export function SignupPanel() {
  const [s, run] = useActionState(signupAction, {});
  if (s.step === "sent" && s.email) {
    return (
      <div role="status" className="space-y-3 text-sm text-dq-navy/75">
        <span className="grid h-12 w-12 place-items-center rounded-full bg-dq-green-soft text-dq-green"><MailCheck className="h-6 w-6" /></span>
        <p className="text-lg font-bold text-dq-navy">Check your email</p>
        <p>We sent a confirmation link to <strong className="text-dq-navy">{s.email}</strong>. Open it on this device to verify your email and set up your school.</p>
        <p className="text-dq-navy/55">No email? Check spam, or wait a minute and try signing up again with the same address.</p>
      </div>
    );
  }
  return (
    <form action={run} className="space-y-5">
      <div className="grid gap-5 sm:grid-cols-2">
      <Field label="Full name" icon={User} name="fullName" required autoComplete="name" />
      <Field label="Work email" icon={Mail} name="email" type="email" required autoComplete="email" placeholder="you@school.edu.in" />
      <Field label="Mobile / WhatsApp" icon={Phone} name="phone" type="tel" required autoComplete="tel" inputMode="tel" placeholder="98765 43210" />
      <Field label="School name" icon={Building2} name="schoolName" required />
      </div>
      <PasswordField label="Password" autoComplete="new-password" meter />
      <Msg s={s} />
      <Submit>Create account</Submit>
    </form>
  );
}

export function ForgotForm() {
  const [s, run] = useActionState(forgotPasswordAction, {});
  return (
    <form action={run} className="space-y-5">
      <Field label="Work email" icon={Mail} name="email" type="email" required autoComplete="email" placeholder="you@school.edu.in" />
      <Msg s={s} />
      <Submit>Email me a reset link</Submit>
    </form>
  );
}

export function ResetForm() {
  const [s, run] = useActionState(resetPasswordAction, {});
  return (
    <form action={run} className="space-y-5">
      <PasswordField label="New password" autoComplete="new-password" meter />
      <PasswordField label="Confirm new password" name="confirm" autoComplete="new-password" />
      <Msg s={s} />
      <Submit>Update password</Submit>
    </form>
  );
}
