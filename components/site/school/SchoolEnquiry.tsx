"use client";
import { useState, type FormEvent } from "react";
import { CheckCircle2, Send } from "lucide-react";

const PHONE = /^(\+91|91|0)?[6-9]\d{9}$/;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const CLASSES = ["Nursery", "KG", "I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX"];
const field = "mt-1 w-full rounded-xl border border-line bg-surface p-3 text-sm focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/40";

/** Working demo enquiry form: validates like the real one, then confirms. Nothing is sent or stored. */
export function SchoolEnquiry() {
  const [done, setDone] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const g = (k: string) => String(f.get(k) ?? "").trim();
    if (g("parent").length < 2 || g("child").length < 2) return setErr("Please enter the parent's and the child's name.");
    if (!PHONE.test(g("phone").replace(/[\s-]/g, ""))) return setErr("Enter a valid 10-digit mobile number.");
    if (g("email") && !EMAIL.test(g("email"))) return setErr("That email address does not look right.");
    setErr(null);
    setDone(g("child"));
  };
  if (done) {
    return (
      <div role="status" className="site-card space-y-3 p-8 text-center">
        <CheckCircle2 className="mx-auto h-12 w-12 text-secondary" />
        <h3 className="text-xl font-bold text-primary">Thank you. Enquiry received for {done}.</h3>
        <p className="text-sm text-muted">This is a demonstration form, so nothing was sent to a school and nothing was stored. On a live DronaIQ school site this goes straight to the admissions pipeline.</p>
        <button type="button" onClick={() => setDone(null)} className="site-btn-ghost">Send another demo enquiry</button>
      </div>
    );
  }
  return (
    <form onSubmit={submit} noValidate className="site-card space-y-4 p-6 sm:p-8">
      <div><h3 className="text-xl font-bold text-primary">Admission Enquiry</h3><p className="text-xs text-muted">Demo form: it validates and confirms, but nothing is sent or stored.</p></div>
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="block text-sm font-medium">Parent&apos;s name<input name="parent" required maxLength={80} autoComplete="name" className={field} /></label>
        <label className="block text-sm font-medium">Child&apos;s name<input name="child" required maxLength={80} className={field} /></label>
        <label className="block text-sm font-medium">Class applying for<select name="cls" className={field}>{CLASSES.map((x) => <option key={x}>{x}</option>)}</select></label>
        <label className="block text-sm font-medium">Phone number<input name="phone" required inputMode="tel" autoComplete="tel" className={field} /></label>
      </div>
      <label className="block text-sm font-medium">Email<input name="email" type="email" autoComplete="email" className={field} /></label>
      <label className="block text-sm font-medium">Message<textarea name="message" rows={3} maxLength={500} className={field} /></label>
      {err ? <p role="alert" className="rounded-lg bg-red-100 p-3 text-sm text-red-900">{err}</p> : null}
      <button className="site-btn w-full justify-center"><Send className="h-4 w-4" />Submit Enquiry</button>
    </form>
  );
}
