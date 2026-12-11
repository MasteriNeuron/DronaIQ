/**
 * Turns a school's published website blocks (entered in the admin portal: admissions, academics, principal's desk)
 * into Aira facts, so every school's assistant can answer on day one. Facts the school types on the Aira page win:
 * a website-derived fact is skipped when the school already has its own fact on that topic.
 */
import type { PackFact } from "./engine";

type Lx = string | { en: string; hi?: string } | undefined | null;
const en = (l: Lx) => (typeof l === "string" ? l : l?.en ?? "").trim();
const hi = (l: Lx) => (typeof l === "string" ? "" : l?.hi ?? "").trim();
const list = (xs: string[]) => xs.map((x, i) => `${i + 1}. ${x}`).join("\n");

export interface SiteBlockRow { block_type: string; enabled?: boolean | null; content: unknown }

export function factsFromSiteBlocks(blocks: SiteBlockRow[], schoolFacts: Pick<PackFact, "topic">[]): PackFact[] {
  const have = new Set(schoolFacts.map((f) => f.topic as string));
  const out: PackFact[] = [];
  const add = (f: Omit<PackFact, "audience" | "keywords"> & { keywords?: string[] }) => {
    if (have.has(f.topic) || !f.answer.trim()) return;
    out.push({ audience: "public", keywords: [], ...f });
  };
  for (const b of blocks) {
    if (b.enabled === false || !b.content || typeof b.content !== "object") continue;
    const c = b.content as Record<string, unknown>;
    if (b.block_type === "admissions") {
      const steps = ((c.steps as Lx[]) ?? []).map(en).filter(Boolean);
      const stepsHi = ((c.steps as Lx[]) ?? []).map(hi);
      if (steps.length) add({ id: "site-adm-steps", topic: "admissions", question: "What are the admission steps?", keywords: ["admission process", "how to apply", "apply"],
        answer: `Here are the admission steps:\n${list(steps)}`, answer_hi: stepsHi.every(Boolean) ? `प्रवेश की प्रक्रिया:\n${list(stepsHi)}` : null });
      const ages = ((c.ageCriteria as { grade: string; minAge: string }[]) ?? []).filter((a) => a.grade && a.minAge);
      const elig = en(c.eligibility as Lx);
      if (ages.length || elig) add({ id: "site-adm-age", topic: "eligibility", question: "What is the age criteria for admission?", keywords: ["age", "eligibility", "how old", "minimum age"],
        answer: [elig, ages.map((a) => `${a.grade}: ${a.minAge}`).join("\n")].filter(Boolean).join("\n\n") });
      const fees = ((c.feeOverview as { grade: string; fee: string }[]) ?? []).filter((f) => f.grade && f.fee);
      if (fees.length) add({ id: "site-adm-fees", topic: "fees", question: "What is the fee structure?", keywords: ["fees", "fee", "tuition", "monthly fee"],
        answer: `Fee overview:\n${fees.map((f) => `- ${f.grade}: ${f.fee}`).join("\n")}\n\nPlease confirm the final fee with the school office.` });
      const open = ((c.classesOpen as string[]) ?? []).filter(Boolean);
      if (open.length && !have.has("admissions")) out.push({ id: "site-adm-open", topic: "admissions", audience: "public", keywords: ["seats", "classes open", "vacancy"],
        question: "Which classes are open for admission?", answer: `Admissions are open for: ${open.join(", ")}.` });
    }
    if (b.block_type === "academics") {
      const stages = ((c.stages as { label: Lx; grades?: string; summary?: Lx }[]) ?? []);
      if (stages.length) add({ id: "site-acad", topic: "programmes", question: "Which classes and programmes do you offer?", keywords: ["classes", "curriculum", "subjects", "stages"],
        answer: stages.map((s) => `- ${en(s.label)}${s.grades ? ` (${s.grades})` : ""}${en(s.summary) ? `: ${en(s.summary)}` : ""}`).join("\n") });
    }
    if (b.block_type === "principal_desk" && typeof c.name === "string" && c.name.trim()) {
      add({ id: "site-principal", topic: "general", question: "Who is the principal?", keywords: ["principal", "head of school"],
        answer: `${c.name.trim()} is the ${typeof c.title === "string" && c.title ? c.title : "Principal"} of the school.` });
    }
  }
  return out;
}
