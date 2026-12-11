"use client";
import { useState, type FormEvent } from "react";
import { CheckCircle2, Send } from "lucide-react";

const PHONE = /^(\+91|91|0)?[6-9]\d{9}$/;
const CLASSES = ["Nursery", "KG", "I", "VI", "IX", "XI"];
const field = "mt-1 w-full rounded-xl border border-line bg-surface p-2.5 text-sm focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/40";

/** Working sandbox form: validates like the real admission form, then confirms. Nothing is sent or stored. */
export function DemoEnquiry({ lang = "en" }: { lang?: "en" | "hi" }) {
  const hi = lang === "hi";
  const [done, setDone] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const g = (k: string) => String(f.get(k) ?? "").trim();
    if (g("parentName").length < 2 || g("childName").length < 2) return setErr(hi ? "कृपया अभिभावक और बच्चे का नाम भरें।" : "Please enter the parent's and child's names.");
    if (!PHONE.test(g("phone").replace(/[\s-]/g, ""))) return setErr(hi ? "10 अंकों का सही मोबाइल नंबर भरें।" : "Enter a valid 10-digit mobile number.");
    setErr(null);
    setDone(g("childName"));
  };
  if (done) {
    return (
      <div role="status" className="surface-recessed space-y-3 p-6 text-center">
        <CheckCircle2 className="mx-auto h-10 w-10 text-accent" />
        <h3 className="text-lg font-semibold">{hi ? `${done} के लिए पूछताछ मिल गई` : `Enquiry received for ${done}`}</h3>
        <p className="text-sm text-muted">{hi ? "यह एक डेमो विद्यालय है, इसलिए कुछ भी भेजा या सहेजा नहीं गया। आपकी अपनी साइट पर यह सीधे आपकी प्रवेश सूची में जाता है।" : "This is a demo school, so nothing was sent or stored. On your own site this goes straight into your admissions pipeline."}</p>
        <a href="/signup" className="site-btn">{hi ? "निःशुल्क ट्रायल शुरू करें" : "Start your free trial"}</a>
      </div>
    );
  }
  return (
    <form onSubmit={submit} noValidate className="surface-recessed space-y-3 p-6">
      <h3 className="text-lg font-semibold">{hi ? "प्रवेश पूछताछ" : "Enquire now"}</h3>
      <p className="text-xs text-muted">{hi ? "आज़माइए: यह एक डेमो विद्यालय है, फ़ॉर्म चलता है पर कुछ भी भेजा या सहेजा नहीं जाता।" : "Try it: this is a live demo school, so the form works but nothing is sent or stored."}</p>
      <label className="block text-sm">{hi ? "अभिभावक का नाम" : "Parent name"}<input name="parentName" required maxLength={80} autoComplete="name" className={field} /></label>
      <label className="block text-sm">{hi ? "मोबाइल नंबर" : "Mobile number"}<input name="phone" required inputMode="tel" autoComplete="tel" className={field} /></label>
      <label className="block text-sm">{hi ? "बच्चे का नाम" : "Child's name"}<input name="childName" required maxLength={80} className={field} /></label>
      <label className="block text-sm">{hi ? "किस कक्षा के लिए" : "Class applying for"}<select name="classApplying" className={field}>{CLASSES.map((x) => <option key={x}>{x}</option>)}</select></label>
      {err ? <p role="alert" className="rounded-lg bg-red-100 p-2 text-sm text-red-900">{err}</p> : null}
      <button className="site-btn"><Send className="h-4 w-4" />{hi ? "पूछताछ भेजें" : "Submit enquiry"}</button>
    </form>
  );
}
