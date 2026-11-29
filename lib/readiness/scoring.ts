import { AREA_LABEL, QUESTIONS, type Area, type Lang, type Question } from "./questions";

export type Answer = "yes" | "partial" | "no";
export type Answers = Partial<Record<string, Answer>>;
const VALUE: Record<Answer, number> = { yes: 1, partial: 0.5, no: 0 };
export type Level = "on_track" | "partly_ready" | "at_risk" | "start_now";

export const LEVEL_LABEL: Record<Level, { en: string; hi: string }> = {
  on_track: { en: "On track", hi: "सही राह पर" },
  partly_ready: { en: "Partly ready", hi: "आंशिक तैयार" },
  at_risk: { en: "At risk", hi: "जोखिम में" },
  start_now: { en: "Start now", hi: "अभी शुरू करें" },
};

const pct = (num: number, den: number) => (den === 0 ? 0 : Math.round((num / den) * 100));
export const levelFor = (score: number): Level => (score >= 85 ? "on_track" : score >= 60 ? "partly_ready" : score >= 30 ? "at_risk" : "start_now");

export interface Result {
  complete: boolean;
  answered: number;
  total: number;
  score: number;
  level: Level;
  byArea: Record<Area, number>;
  /** Unmet items, most important first (higher weight first, then "no" before "partial"). */
  gaps: { question: Question; answer: Answer }[];
}

/** Unanswered questions count as "no": an unknown is a risk, not a pass. */
export function score(answers: Answers, questions: Question[] = QUESTIONS): Result {
  let got = 0, max = 0;
  const area: Record<Area, [number, number]> = { dpdp: [0, 0], cbse: [0, 0] };
  const gaps: Result["gaps"] = [];
  let answered = 0;
  for (const q of questions) {
    const a = answers[q.id];
    if (a !== undefined && a in VALUE) answered++;
    const v = a !== undefined && a in VALUE ? VALUE[a] : 0;
    got += v * q.weight; max += q.weight;
    area[q.area][0] += v * q.weight; area[q.area][1] += q.weight;
    if (v < 1) gaps.push({ question: q, answer: a !== undefined && a in VALUE ? a : "no" });
  }
  gaps.sort((x, y) => y.question.weight - x.question.weight || VALUE[x.answer] - VALUE[y.answer]);
  const s = pct(got, max);
  return {
    complete: answered === questions.length, answered, total: questions.length, score: s, level: levelFor(s),
    byArea: { dpdp: pct(...area.dpdp), cbse: pct(...area.cbse) }, gaps,
  };
}

/** Pre-filled Click-to-WhatsApp message. Contains the score and gap names only: no student or parent data. */
export function whatsappMessage(r: Result, lang: Lang, school?: string): string {
  const name = school?.trim().slice(0, 80);
  const top = r.gaps.slice(0, 3).map((g, i) => `${i + 1}) ${g.question.short[lang]}`).join(", ");
  if (lang === "hi") {
    return `नमस्ते DronaIQ, ${name ? `${name} के लिए ` : ""}मैंने DPDP और CBSE तैयारी जाँच पूरी की। स्कोर: ${r.score}/100 (${LEVEL_LABEL[r.level].hi})।${top ? ` मुख्य कमियाँ: ${top}।` : ""} कृपया इन्हें दूर करने में मदद करें।`;
  }
  return `Hello DronaIQ, ${name ? `I'm from ${name}. ` : ""}I completed the DPDP & CBSE readiness check. Score: ${r.score}/100 (${LEVEL_LABEL[r.level].en}).${top ? ` Top gaps: ${top}.` : ""} I'd like help closing them.`;
}

export { AREA_LABEL };
