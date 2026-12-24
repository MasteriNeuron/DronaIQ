"use client";

import { useState } from "react";
import raw from "./alumni.module.css";

const s = raw as Record<string, string>;

const OCCUPATIONS: [string, string][] = [
  ["student", "Studying / पढ़ाई"], ["employed", "Job / नौकरी"], ["self_employed", "Self-employed / स्वरोज़गार"], ["entrepreneur", "Own business / अपना व्यवसाय"],
  ["civil_services", "Civil services / सिविल सेवा"], ["defence", "Defence / रक्षा सेवा"], ["research_academia", "Research or teaching / शोध या शिक्षण"],
  ["homemaker", "Homemaker / गृहिणी"], ["seeking", "Looking for work / काम की तलाश"], ["other", "Other / अन्य"],
];

const MESSAGES: Record<string, string> = {
  already_registered: "You are already registered. The school will contact you. / आप पहले से पंजीकृत हैं।",
  rate_limited: "Too many tries. Please wait a few minutes. / कृपया कुछ मिनट बाद कोशिश करें।",
  invalid_links: "One of the profile links is not right. Paste the full link from your profile page. / प्रोफ़ाइल लिंक सही नहीं है।",
  forbidden: "This form is not available right now. / यह फ़ॉर्म अभी उपलब्ध नहीं है।",
};

function str(f: FormData, k: string): string | null {
  const v = String(f.get(k) ?? "").trim();
  return v === "" ? null : v;
}

function F({ name, en, hi, type = "text", hint, required, autoComplete, inputMode }: { name: string; en: string; hi: string; type?: string; hint?: string; required?: boolean; autoComplete?: string; inputMode?: "tel" | "email" | "url" | "text" }) {
  return (
    <label className={s.field}>
      <span className={s.label}>{en} <span className={s.labelHi}>/ {hi}</span>{required ? " *" : ""}</span>
      <input className={s.input} name={name} type={type} required={required} autoComplete={autoComplete} inputMode={inputMode} maxLength={name === "achievements" ? 1000 : 200} />
      {hint ? <span className={s.hint}>{hint}</span> : null}
    </label>
  );
}

/** Public alumni sign-up. Posts to /api/alumni/join; the school comes from the host, never from the form. */
/** school: the slug, sent only when the page is served from the platform host (dronaiq.in/s/<slug>), where the host names no school. */
export function AlumniJoinForm({ firstYear, lastYear, schoolName, school }: { firstYear: number; lastYear: number; schoolName: string; school?: string }) {
  const [state, setState] = useState<"idle" | "sending" | "done">("idle");
  const [error, setError] = useState<string | null>(null);
  const years: number[] = [];
  for (let y = lastYear; y >= firstYear; y--) years.push(y);

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (state === "sending") return;
    const f = new FormData(e.currentTarget);
    const body = {
      full_name: str(f, "full_name") ?? "", passing_year: Number(f.get("passing_year")), last_class: str(f, "last_class"),
      phone: str(f, "phone"), email: str(f, "email"), city: str(f, "city"), country: str(f, "country"),
      occupation: str(f, "occupation"), organisation: str(f, "organisation"), designation: str(f, "designation"),
      institution: str(f, "institution"), field_or_course: str(f, "field_or_course"), achievements: str(f, "achievements"),
      linkedin: str(f, "linkedin"), instagram: str(f, "instagram"), scholar: str(f, "scholar"), website: str(f, "website"),
      willing_to_mentor: f.get("willing_to_mentor") === "on", directory_consent: f.get("directory_consent") === "on",
      company_url: String(f.get("company_url") ?? ""),
    };
    if (!body.phone && !body.email) { setError("Please give a phone number or an email. / फ़ोन नंबर या ईमेल दें।"); return; }
    setError(null); setState("sending");
    try {
      const res = await fetch(school ? `/api/alumni/join?school=${encodeURIComponent(school)}` : "/api/alumni/join", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
      if (res.ok) { setState("done"); return; }
      const j = (await res.json().catch(() => ({}))) as { error?: string; message?: string };
      const base = MESSAGES[j.error ?? ""] ?? (res.status === 422 || res.status === 400 ? "Please check the highlighted details and try again. / कृपया जानकारी जाँचें।" : "Something went wrong. Please try again. / कुछ गड़बड़ हुई, फिर कोशिश करें।");
      setError(j.error === "invalid_links" && j.message ? `${base} (${j.message})` : base);
    } catch {
      setError("No connection. Please try again. / इंटरनेट नहीं है, फिर कोशिश करें।");
    }
    setState("idle");
  }

  if (state === "done") {
    return <p role="status" className={s.done}>Thank you! {schoolName} will confirm your details, then you can appear in the alumni list. / धन्यवाद! स्कूल आपकी जानकारी की पुष्टि करेगा।</p>;
  }

  return (
    <form className={s.form} onSubmit={submit} noValidate={false} aria-label="Alumni registration">
      <fieldset className={s.fieldset}>
        <legend className={s.legend}>About you / आपके बारे में</legend>
        <div className={s.grid}>
          <F name="full_name" en="Full name" hi="पूरा नाम" required autoComplete="name" />
          <label className={s.field}>
            <span className={s.label}>Year you left school <span className={s.labelHi}>/ स्कूल छोड़ने का वर्ष</span> *</span>
            <select className={s.input} name="passing_year" required defaultValue="">
              <option value="" disabled>Select / चुनें</option>
              {years.map((y) => <option key={y} value={y}>{y}</option>)}
            </select>
          </label>
          <F name="last_class" en="Last class" hi="अंतिम कक्षा" hint="For example 10 or 12" />
          <F name="phone" en="Mobile number" hi="मोबाइल नंबर" type="tel" inputMode="tel" autoComplete="tel" hint="Phone or email is needed" />
          <F name="email" en="Email" hi="ईमेल" type="email" inputMode="email" autoComplete="email" />
          <F name="city" en="City" hi="शहर" autoComplete="address-level2" />
          <F name="country" en="Country" hi="देश" autoComplete="country-name" />
        </div>
      </fieldset>
      <fieldset className={s.fieldset}>
        <legend className={s.legend}>What you do now / अभी आप क्या करते हैं</legend>
        <div className={s.grid}>
          <label className={s.field}>
            <span className={s.label}>Occupation <span className={s.labelHi}>/ पेशा</span></span>
            <select className={s.input} name="occupation" defaultValue="">
              <option value="">Select / चुनें</option>
              {OCCUPATIONS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </select>
          </label>
          <F name="organisation" en="Company or organisation" hi="संस्था" />
          <F name="designation" en="Role" hi="पद" />
          <F name="institution" en="College or university" hi="कॉलेज या विश्वविद्यालय" />
          <F name="field_or_course" en="Course or field" hi="पाठ्यक्रम या क्षेत्र" />
        </div>
        <label className={s.field}>
          <span className={s.label}>Achievements <span className={s.labelHi}>/ उपलब्धियाँ</span></span>
          <textarea className={`${s.input} ${s.area}`} name="achievements" maxLength={1000} />
        </label>
      </fieldset>
      <fieldset className={s.fieldset}>
        <legend className={s.legend}>Your profiles (optional) / आपकी प्रोफ़ाइल (वैकल्पिक)</legend>
        <div className={s.grid}>
          <F name="linkedin" en="LinkedIn" hi="लिंक्डइन" inputMode="url" hint="linkedin.com/in/your-name" />
          <F name="instagram" en="Instagram" hi="इंस्टाग्राम" inputMode="url" hint="instagram.com/your-name or @your-name" />
          <F name="scholar" en="Google Scholar" hi="गूगल स्कॉलर" inputMode="url" hint="Link to your Scholar profile" />
          <F name="website" en="Website" hi="वेबसाइट" inputMode="url" />
        </div>
      </fieldset>
      <fieldset className={s.fieldset}>
        <legend className={s.legend}>Your choices / आपकी सहमति</legend>
        <label className={s.check}><input type="checkbox" name="directory_consent" /><span>Show my name, year, work and the links above in the school&apos;s alumni list. My phone and email are never shown. / मेरा नाम, वर्ष, कार्य और लिंक स्कूल की पूर्व छात्र सूची में दिखाएँ। फ़ोन और ईमेल कभी नहीं दिखेंगे।</span></label>
        <label className={s.check}><input type="checkbox" name="willing_to_mentor" /><span>I can guide current students. / मैं मौजूदा छात्रों को मार्गदर्शन दे सकता/सकती हूँ।</span></label>
      </fieldset>
      <div className={s.trap} aria-hidden="true"><label>Company website<input name="company_url" tabIndex={-1} autoComplete="off" /></label></div>
      {error ? <p role="alert" className={s.error}>{error}</p> : null}
      <button className={s.btn} type="submit" disabled={state === "sending"}>{state === "sending" ? "Sending… / भेज रहे हैं…" : "Join the alumni list / पूर्व छात्र सूची में जुड़ें"}</button>
    </form>
  );
}
