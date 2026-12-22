"use client";
import { useId, useState, type ComponentType, type FormEvent, type InputHTMLAttributes } from "react";
import { ArrowRight, Building2, CheckCircle2, MapPin, MessageCircle, User, Users, type LucideProps } from "lucide-react";
import { waLink } from "@/lib/marketing/site";
import { checkPersonName, checkSchoolName } from "@/lib/forms/name";
import { checkPhone, isCountryCode } from "@/lib/forms/phone";
import { PhoneField } from "@/components/forms/PhoneField";

const phoneStyles = { input: "block w-full rounded-lg border border-dq-line bg-white px-3 py-2.5 text-sm text-dq-navy placeholder:text-dq-navy/35 focus:border-dq-navy focus:outline-none focus:ring-2 focus:ring-dq-saffron/40", label: "mb-1.5 block text-sm font-medium text-dq-navy" };
type Icon = ComponentType<LucideProps>;
const cls = "block w-full rounded-lg border border-dq-line bg-white py-2.5 pl-10 pr-3 text-sm text-dq-navy placeholder:text-dq-navy/35 focus:border-dq-navy focus:outline-none focus:ring-2 focus:ring-dq-saffron/40";

function F({ label, icon: I, name, ...rest }: { label: string; icon: Icon; name: string } & InputHTMLAttributes<HTMLInputElement>) {
  const id = useId();
  return (
    <div>
      <label htmlFor={id} className="block text-sm font-medium text-dq-navy">{label}</label>
      <div className="relative mt-1.5"><I className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-dq-navy/40" aria-hidden /><input id={id} name={name} className={cls} {...rest} /></div>
    </div>
  );
}

/**
 * Demo request. There is no platform-level lead endpoint (/api/enquiry is the per-school parent form and needs a tenant),
 * so the validated details go to the sales WhatsApp as a ready-made message.
 */
export function InlineDemoForm() {
  const [wa, setWa] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    if (String(f.get("website") ?? "")) return; // honeypot
    const g = (k: string) => String(f.get(k) ?? "").trim();
    const name = checkPersonName(g("name")), school = checkSchoolName(g("school"));
    if (!name.ok) return setErr(`Your name: ${name.error}`);
    if (!school.ok) return setErr(school.error);
    if (!/\p{L}{2}/u.test(g("city"))) return setErr("Enter your city.");
    const c = g("phoneCountry");
    const ph = checkPhone(g("phone"), isCountryCode(c) ? c : "IN");
    if (!ph.ok) return setErr(ph.error);
    const phone = ph.value;
    const n = Number(g("students"));
    if (!Number.isFinite(n) || n < 1) return setErr("Enter the approximate number of students.");
    setErr(null);
    setWa(waLink(`Hello DronaIQ, I'd like a demo.\nName: ${name.value}\nSchool: ${school.value}, ${g("city")}\nStudents: ${n}\nPhone: ${phone}`));
  };
  if (wa) {
    return (
      <div role="status" className="dq-glass-light rounded-2xl p-7 text-center">
        <span className="mx-auto grid h-14 w-14 place-items-center rounded-full bg-dq-green-soft text-dq-green"><CheckCircle2 className="h-7 w-7" /></span>
        <p className="mt-4 text-xl font-bold text-dq-navy">Your demo request is ready</p>
        <p className="mt-1 text-sm text-dq-navy/70">Send it on WhatsApp and we will reply within one working day, in Hindi or English.</p>
        <a href={wa} className="dq-btn-saffron dq-sheen mt-5 inline-flex items-center gap-2 rounded-lg px-6 py-3"><MessageCircle className="h-4 w-4" />Send on WhatsApp</a>
      </div>
    );
  }
  return (
    <form onSubmit={submit} noValidate className="dq-glass-light space-y-4 rounded-2xl p-6 md:p-7">
      <div><p className="text-lg font-bold text-dq-navy">Book a 20-minute walkthrough</p><p className="text-sm text-dq-navy/65">We set up a demo with your school&apos;s name on it.</p></div>
      <input type="text" name="website" tabIndex={-1} autoComplete="off" aria-hidden className="sr-only" />
      <div className="grid gap-4 sm:grid-cols-2">
        <F label="Your name" icon={User} name="name" required autoComplete="name" />
        <F label="School name" icon={Building2} name="school" required />
        <F label="City" icon={MapPin} name="city" required autoComplete="address-level2" />
        <PhoneField label="Phone / WhatsApp" styles={phoneStyles} />
      </div>
      <F label="Number of students" icon={Users} name="students" type="number" min={1} max={20000} inputMode="numeric" required placeholder="500" />
      {err ? <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{err}</p> : null}
      <button type="submit" className="dq-btn-saffron dq-sheen inline-flex w-full items-center justify-center gap-2 rounded-lg px-5 py-3 text-sm">Request my demo<ArrowRight className="h-4 w-4" /></button>
    </form>
  );
}
