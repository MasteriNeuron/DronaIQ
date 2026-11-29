"use client";
import { useMemo, useState } from "react";
import { AREA_LABEL, QUESTIONS, type Lang } from "@/lib/readiness/questions";
import { LEVEL_LABEL, score, whatsappMessage, type Answer, type Answers } from "@/lib/readiness/scoring";
import { waLink } from "@/lib/marketing/site";

const OPTS: { v: Answer; en: string; hi: string }[] = [
  { v: "yes", en: "Yes", hi: "हाँ" }, { v: "partial", en: "Partly", hi: "आंशिक" }, { v: "no", en: "No / not sure", hi: "नहीं / पता नहीं" },
];
const W = ["mk-w-0", "mk-w-10", "mk-w-20", "mk-w-30", "mk-w-40", "mk-w-50", "mk-w-60", "mk-w-70", "mk-w-80", "mk-w-90", "mk-w-100"] as const;
const bar = (p: number) => W[Math.round(p / 10)];

export function ReadinessChecker() {
  const [lang, setLang] = useState<Lang>("en");
  const [answers, setAnswers] = useState<Answers>({});
  const [i, setI] = useState(0);
  const [school, setSchool] = useState("");
  const current = QUESTIONS[i];
  const done = !current;
  const result = useMemo(() => score(answers), [answers]);
  const t = (en: string, hi: string) => (lang === "hi" ? hi : en);

  const answer = (v: Answer) => { if (!current) return; setAnswers((a) => ({ ...a, [current.id]: v })); setI((n) => n + 1); };

  return (
    <div className="surface-paper mx-auto max-w-2xl p-5 md:p-8">
      <div className="mb-4 flex items-center justify-between">
        <p className="text-muted text-sm">{done ? t("Your result", "आपका परिणाम") : t(`Question ${i + 1} of ${QUESTIONS.length}`, `प्रश्न ${i + 1} / ${QUESTIONS.length}`)}</p>
        <div role="group" aria-label="Language" className="flex gap-1 text-sm">
          {(["en", "hi"] as const).map((l) => (
            <button key={l} type="button" onClick={() => setLang(l)} aria-pressed={lang === l} className={`rounded-lg px-3 py-1 ${lang === l ? "mk-dark" : "border-line border"}`}>{l === "en" ? "English" : "हिन्दी"}</button>))}
        </div>
      </div>

      {current ? (
        <div>
          <div className="mk-bar mb-5"><div className={`h-full bg-accent ${bar((i / QUESTIONS.length) * 100)}`} /></div>
          <p className="drona-gold text-xs font-semibold uppercase">{AREA_LABEL[current.area][lang]}</p>
          <h2 className="drona-navy mt-2 text-xl font-semibold">{current.q[lang]}</h2>
          <div className="mt-5 grid gap-2 sm:grid-cols-3">
            {OPTS.map((o) => (<button key={o.v} type="button" onClick={() => answer(o.v)} className="border-line dq-press hover:border-accent rounded-lg border px-4 py-3 font-medium">{o[lang]}</button>))}
          </div>
          {i > 0 && <button type="button" onClick={() => setI(i - 1)} className="text-muted mt-4 text-sm underline">{t("Back", "वापस")}</button>}
        </div>
      ) : (
        <div className="space-y-5">
          <div>
            <p className="font-display drona-navy text-5xl font-semibold">{result.score}<span className="text-muted text-2xl">/100</span></p>
            <p className="font-semibold">{LEVEL_LABEL[result.level][lang]}</p>
          </div>
          {(["dpdp", "cbse"] as const).map((a) => (
            <div key={a}><p className="text-sm font-medium">{AREA_LABEL[a][lang]}: {result.byArea[a]}%</p><div className="mk-bar mt-1"><div className={`h-full bg-accent ${bar(result.byArea[a])}`} /></div></div>))}
          {result.gaps.length > 0 && (
            <div>
              <h3 className="drona-navy font-semibold">{t("Fix these first", "सबसे पहले ये सुधारें")}</h3>
              <ol className="mt-2 list-decimal space-y-2 pl-5 text-sm">
                {result.gaps.slice(0, 5).map((g) => (<li key={g.question.id}><span className="font-medium">{g.question.short[lang]}</span>: {g.question.fix[lang]}</li>))}
              </ol>
            </div>)}
          <div>
            <label htmlFor="school" className="text-sm font-medium">{t("School name (optional, included in the message)", "स्कूल का नाम (वैकल्पिक, संदेश में जुड़ेगा)")}</label>
            <input id="school" value={school} maxLength={80} onChange={(e) => setSchool(e.target.value)} className="border-line mt-1 w-full rounded-lg border px-3 py-2" />
          </div>
          <a href={waLink(whatsappMessage(result, lang, school))} className="mk-gold-btn dq-press block rounded-lg px-4 py-3 text-center font-semibold">{t("Send my result on WhatsApp", "मेरा परिणाम WhatsApp पर भेजें")}</a>
          <p className="text-muted text-xs">{t("Nothing is stored. Only your score and gap names are put in the message, which you review before sending. This is a self-assessment, not legal advice.", "कुछ भी सहेजा नहीं जाता। संदेश में केवल स्कोर और कमियों के नाम होते हैं, जिन्हें भेजने से पहले आप देख सकते हैं। यह स्व-मूल्यांकन है, कानूनी सलाह नहीं।")}</p>
          <button type="button" onClick={() => { setAnswers({}); setI(0); }} className="text-muted text-sm underline">{t("Start over", "फिर से शुरू करें")}</button>
        </div>
      )}
    </div>
  );
}
