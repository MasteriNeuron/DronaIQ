"use client";
import { useActionState, useEffect, useRef, useState } from "react";
import { useFormStatus } from "react-dom";
import { createSchoolAction } from "@/app/onboarding/actions";
import { BOARDS, STRENGTH_BANDS } from "@/lib/onboarding/input";
import { slugify } from "@/lib/onboarding/slugs";
import { checkIndianPin } from "@/lib/forms/india-pin";
import { checkPersonName, checkSchoolName } from "@/lib/forms/name";
import { checkPhone, type CountryCode } from "@/lib/forms/phone";
import { IndiaAddressFields } from "@/components/forms/IndiaAddressFields";
import { PhoneField } from "@/components/forms/PhoneField";
import { LookPicker } from "./LookPicker";
import { NO_SECTIONS, SectionPicker } from "./SectionPicker";
import { PreschoolPicker } from "./PreschoolPicker";
import { preschoolDesign, DEFAULT_PRESCHOOL_DESIGN } from "@/lib/site/preschool/catalog";
import { LAYOUT_COUNT, PALETTE_COUNT } from "@/lib/site/design";


const input = "mt-1 block w-full rounded-lg border border-adm-line bg-white px-3 py-2.5 text-sm focus:border-adm-navy focus:outline-none focus:ring-2 focus:ring-adm-gold/50";
type Slug = { state: "idle" | "checking" | "ok" | "taken" | "reserved" | "invalid" };

function Create() {
  const { pending } = useFormStatus();
  return <button type="submit" disabled={pending} className="rounded-lg bg-adm-gold px-5 py-2.5 text-sm font-semibold text-adm-navy hover:brightness-95 disabled:opacity-60">{pending ? "Building your school website…" : "Create my school"}</button>;
}

const fieldStyles = { input: input, label: "block text-sm font-medium", error: "mt-1 text-xs text-red-700", hint: "mt-1 text-xs text-adm-mute" };

/** askContact: the person joined with Google and we have no mobile number (or full name) for them yet. */
export function OnboardingWizard({ initialName, askContact }: { initialName: string; askContact: { fullName: string } | null }) {
  const [step, setStep] = useState(1);
  const [v, setV] = useState({ schoolName: initialName, city: "", state: "", district: "", pin: "", board: "CBSE", strength: "300-700", slug: slugify(initialName), themeId: "royal-oxford", layout: "aurora", palette: "sapphire-sun", kind: "school", preschool: DEFAULT_PRESCHOOL_DESIGN, ...NO_SECTIONS });
  const [who, setWho] = useState({ fullName: askContact?.fullName ?? "", phone: "", phoneCountry: "IN" as CountryCode });
  const [shown, setShown] = useState(false);
  const [result, setResult] = useState<{ slug: string; state: Slug["state"] } | null>(null);
  const [s, run] = useActionState(createSchoolAction, {});
  const touched = useRef(false);
  const set = (k: keyof typeof v, val: string) => setV((p) => ({ ...p, [k]: val }));

  useEffect(() => {
    if (!v.slug) return;
    const ctl = new AbortController();
    const t = setTimeout(async () => {
      try {
        const r = await fetch(`/api/onboarding/slug-check?slug=${encodeURIComponent(v.slug)}`, { signal: ctl.signal });
        const j = (await r.json()) as { available: boolean; reason: string | null };
        setResult({ slug: v.slug, state: j.available ? "ok" : j.reason === "reserved" ? "reserved" : j.reason === "taken" ? "taken" : "invalid" });
      } catch { /* aborted or offline: stays "checking"; the server re-validates on submit */ }
    }, 350);
    return () => { clearTimeout(t); ctl.abort(); };
  }, [v.slug]);
  // "checking" is derived: no verdict yet for the slug currently typed.
  const slug: Slug = !v.slug ? { state: "idle" } : result?.slug === v.slug ? { state: result.state } : { state: "checking" };

  const errOf = (r: { ok: true } | { ok: false; error: string }) => (r.ok ? undefined : r.error);
  const all: Partial<Record<"fullName" | "phone" | "schoolName" | "city" | "pin" | "state" | "district", string | undefined>> = {
    fullName: askContact ? errOf(checkPersonName(who.fullName)) : undefined,
    phone: askContact ? errOf(checkPhone(who.phone, who.phoneCountry)) : undefined,
    schoolName: errOf(checkSchoolName(v.schoolName)),
    city: v.city.trim().length < 2 ? "Enter the city or town." : undefined,
    pin: errOf(checkIndianPin(v.pin, v.state)),
    state: v.state ? undefined : "Choose the state.",
    district: v.district.trim().length < 2 ? "Choose the district." : undefined,
  };
  const problems = Object.fromEntries(Object.entries(all).filter(([, e]) => e)) as typeof all;
  const step1Valid = Object.keys(problems).length === 0 && slug.state === "ok";
  const err = (k: keyof typeof problems) => (shown ? problems[k] : undefined);
  const hint = { idle: "", checking: "Checking…", ok: "Available", taken: "Already taken", reserved: "Reserved, please choose another", invalid: "Use 3–40 letters, numbers or hyphens" }[slug.state];

  return (
    <form action={run} className="space-y-8">
      {(Object.keys(v) as (keyof typeof v)[]).map((k) => <input key={k} type="hidden" name={k} value={v[k]} />)}
      {askContact ? (Object.keys(who) as (keyof typeof who)[]).map((k) => <input key={k} type="hidden" name={k} value={who[k]} />) : null}
      <ol className="mx-auto flex max-w-3xl items-center gap-3 text-sm" aria-label="Progress">
        {["Your school", "Choose a look", "Launch"].map((l, i) => (
          <li key={l} aria-current={step === i + 1 || undefined} className={`flex items-center gap-2 ${step === i + 1 ? "font-semibold text-adm-navy" : "text-adm-mute"}`}>
            <span className={`grid h-6 w-6 place-items-center rounded-full text-xs ${step >= i + 1 ? "bg-adm-navy text-white" : "bg-slate-200"}`}>{i + 1}</span>{l}{i < 2 ? <span aria-hidden className="mx-1 text-adm-line">—</span> : null}
          </li>
        ))}
      </ol>

      {step === 1 && (
        <section className="mx-auto max-w-3xl space-y-4" aria-labelledby="s1">
          <h1 id="s1" className="font-display text-3xl font-semibold text-adm-navy">Tell us about your school</h1>
          {askContact ? (
            <div className="grid gap-4 rounded-xl border border-adm-line bg-white p-4 sm:grid-cols-2">
              <p className="text-sm text-adm-mute sm:col-span-2">You signed up with Google, so we need two details about you first.</p>
              <label className="block text-sm font-medium">Your full name
                <input value={who.fullName} onChange={(e) => setWho((w) => ({ ...w, fullName: e.target.value }))} autoComplete="name" aria-invalid={Boolean(err("fullName"))} className={input} />
                {err("fullName") ? <span className="mt-1 block text-xs font-normal text-red-700">{err("fullName")}</span> : null}
              </label>
              <PhoneField name="phoneUi" styles={fieldStyles} value={who.phone} country={who.phoneCountry} onChange={(p) => setWho((w) => ({ ...w, phone: p.phone, phoneCountry: p.country }))} error={err("phone")} />
            </div>
          ) : null}
          <label className="block text-sm font-medium">School name
            <input value={v.schoolName} onChange={(e) => { set("schoolName", e.target.value); if (!touched.current) set("slug", slugify(e.target.value)); }} aria-invalid={Boolean(err("schoolName"))} className={input} />
            {err("schoolName") ? <span className="mt-1 block text-xs font-normal text-red-700">{err("schoolName")}</span> : null}
          </label>
          <fieldset>
            <legend className="text-sm font-medium">Type of school</legend>
            <div className="mt-1 grid gap-2 sm:grid-cols-2">
              {([["school", "School", "Classes from Nursery or Class 1 upwards"], ["preschool", "Pre-school or play school", "Playgroup, Nursery, LKG and UKG"]] as const).map(([k, label, note]) => (
                <label key={k} className={`flex cursor-pointer items-start gap-2 rounded-lg border p-3 text-sm ${v.kind === k ? "border-adm-navy bg-white" : "border-adm-line"}`}>
                  <input type="radio" name="kindUi" checked={v.kind === k} onChange={() => set("kind", k)} className="mt-1" />
                  <span><span className="block font-semibold">{label}</span><span className="text-adm-mute">{note}</span></span>
                </label>
              ))}
            </div>
          </fieldset>
          <IndiaAddressFields
            styles={fieldStyles} names={{ pin: "pinUi", state: "stateUi", district: "districtUi" }}
            value={{ pin: v.pin, state: v.state, district: v.district }}
            onChange={(a) => setV((p) => ({ ...p, pin: a.pin, state: a.state, district: a.district, city: p.city || (a.district && p.district !== a.district ? a.district : p.city) }))}
            errors={{ pin: err("pin"), state: err("state"), district: err("district") }}
          />
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="block text-sm font-medium">City or town<input value={v.city} onChange={(e) => set("city", e.target.value)} autoComplete="address-level2" aria-invalid={Boolean(err("city"))} className={input} />
              {err("city") ? <span className="mt-1 block text-xs font-normal text-red-700">{err("city")}</span> : null}</label>
            <div aria-hidden className="hidden sm:block" />
            <label className="block text-sm font-medium">Board
              <select value={v.board} onChange={(e) => set("board", e.target.value)} className={input}>{BOARDS.map((b) => <option key={b}>{b}</option>)}</select></label>
            <label className="block text-sm font-medium">Student strength
              <select value={v.strength} onChange={(e) => set("strength", e.target.value)} className={input}>{STRENGTH_BANDS.map((b) => <option key={b}>{b}</option>)}</select></label>
          </div>
          <div>
            <label className="block text-sm font-medium" htmlFor="sub">Your web address</label>
            <div className="mt-1 flex items-center gap-1">
              <span className="shrink-0 text-sm text-adm-mute">dronaiq.in/s/</span>
              <input id="sub" value={v.slug} onChange={(e) => { touched.current = true; set("slug", e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, "")); }} className={input + " mt-0"} aria-describedby="sub-h" />
            </div>
            <p id="sub-h" role="status" className={`mt-1 text-xs ${slug.state === "ok" ? "text-emerald-700" : slug.state === "checking" || slug.state === "idle" ? "text-adm-mute" : "text-red-700"}`}>{hint}</p>
          </div>
          {shown && !step1Valid ? <p role="alert" className="text-sm text-red-700">Please fix the details marked in red.</p> : null}
          <button type="button" aria-disabled={!step1Valid} onClick={() => { setShown(true); if (step1Valid) setStep(2); }} className={`rounded-lg bg-adm-navy px-5 py-2.5 text-sm font-semibold text-white ${step1Valid ? "" : "opacity-60"}`}>Continue</button>
        </section>
      )}

      {step === 2 && (
        <section aria-labelledby="s2">
          <h1 id="s2" className="font-display text-3xl font-semibold text-adm-navy">Pick your school&apos;s look</h1>
          {v.kind === "preschool" ? (
            <>
              <p className="mt-1 text-sm text-adm-mute">Designs made for pre-schools and play schools. Open any of them as a full page before you choose. You can change it later.</p>
              <PreschoolPicker value={v.preschool} district={v.district || v.city} state={v.state} onChange={(id) => set("preschool", id)} />
            </>
          ) : (
            <>
              <p className="mt-1 text-sm text-adm-mute">{LAYOUT_COUNT} layouts and {PALETTE_COUNT} colour palettes. Take your time: open any look as a full website before you choose. You can change it later.</p>
              <LookPicker layout={v.layout} palette={v.palette} district={v.district || v.city} state={v.state} onChange={(d) => setV((p) => ({ ...p, ...d }))} />
              <SectionPicker value={v} layout={v.layout} palette={v.palette} onChange={(d) => setV((p) => ({ ...p, ...d }))} onPalette={(palette) => setV((p) => ({ ...p, palette }))} />
            </>
          )}
          <div className="mt-6 flex gap-3"><button type="button" onClick={() => setStep(1)} className="rounded-lg border border-adm-line px-5 py-2.5 text-sm">Back</button><button type="button" onClick={() => setStep(3)} className="rounded-lg bg-adm-navy px-5 py-2.5 text-sm font-semibold text-white">Continue</button></div>
        </section>
      )}

      {step === 3 && (
        <section className="mx-auto max-w-3xl space-y-4" aria-labelledby="s3">
          <h1 id="s3" className="font-display text-3xl font-semibold text-adm-navy">Ready to launch</h1>
          <dl className="grid gap-3 rounded-xl border border-adm-line bg-white p-5 text-sm sm:grid-cols-2">
            <div><dt className="text-adm-mute">School</dt><dd className="font-medium">{v.schoolName}</dd></div>
            <div><dt className="text-adm-mute">Location</dt><dd className="font-medium">{v.city}, {v.district && v.district !== v.city ? `${v.district}, ` : ""}{v.state} {v.pin}</dd></div>
            <div><dt className="text-adm-mute">Board · strength</dt><dd className="font-medium">{v.board} · {v.strength}</dd></div>
            <div><dt className="text-adm-mute">Website</dt><dd className="font-medium">dronaiq.in/s/{v.slug}</dd></div>
            <div><dt className="text-adm-mute">Design</dt><dd className="font-medium">{v.kind === "preschool" ? `Pre-school · ${preschoolDesign(v.preschool)?.name ?? ""}` : `${v.layout.charAt(0).toUpperCase() + v.layout.slice(1)} · ${v.palette.replace(/-/g, " ")}`}</dd></div>
          </dl>
          <p className="text-sm text-adm-mute">We will build your full school website and start your 14-day free trial. No card needed.</p>
          {s.message ? <p role="alert" className="text-sm text-red-700">{s.message}</p> : null}
          <div className="flex gap-3"><button type="button" onClick={() => setStep(2)} className="rounded-lg border border-adm-line px-5 py-2.5 text-sm">Back</button><Create /></div>
        </section>
      )}
    </form>
  );
}
