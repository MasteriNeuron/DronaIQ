/**
 * Turns a school's published website blocks (entered in the admin portal: admissions, academics, principal's desk)
 * into Aira facts, so every school's assistant can answer on day one. Facts the school types on the Aira page win:
 * a website-derived fact is skipped when the school already has its own fact on that topic.
 */
import type { PackFact, PackNotice } from "./engine";
import { istToday } from "@/lib/admin/format";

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
      const ages = ((c.ageCriteria as { grade: string; minAge: Lx }[]) ?? []).map((a) => ({ grade: a.grade, minAge: en(a.minAge) })).filter((a) => a.grade && a.minAge);
      const elig = en(c.eligibility as Lx);
      if (ages.length || elig) add({ id: "site-adm-age", topic: "eligibility", question: "What is the age criteria for admission?", keywords: ["age", "eligibility", "how old", "minimum age"],
        answer: [elig, ages.map((a) => `${a.grade}: ${a.minAge}`).join("\n")].filter(Boolean).join("\n\n") });
      const fees = ((c.feeOverview as { grade: string; fee: Lx }[]) ?? []).map((f) => ({ grade: f.grade, fee: en(f.fee) })).filter((f) => f.grade && f.fee);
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
    if (b.block_type === "footer") {
      const t = (c.transport ?? {}) as { summary?: Lx; safetyPoints?: Lx[] };
      const pts = (t.safetyPoints ?? []).map(en).filter(Boolean);
      if (en(t.summary) || pts.length) add({ id: "site-transport", topic: "transport", question: "Does the school provide transport?", keywords: ["bus", "transport", "van", "pickup", "drop"],
        answer: [en(t.summary), pts.length ? `Safety on every route:\n${pts.map((x) => `- ${x}`).join("\n")}` : ""].filter(Boolean).join("\n\n") + "\n\nFor routes and bus fees, please ask the school office." });
    }
    if (b.block_type === "hero") {
      const stats = ((c.stats as { label: Lx; value?: string }[]) ?? []).filter((x) => en(x.label) && x.value);
      if (stats.length) add({ id: "site-glance", topic: "general", question: "Tell me about the school", keywords: ["about", "ratio", "results", "affiliation", "legacy", "established", "glance"],
        answer: `${en(c.headline as Lx) ? `${en(c.headline as Lx)}.\n\n` : ""}The school at a glance:\n${stats.map((x) => `- ${en(x.label)}: ${x.value}`).join("\n")}${en(c.motto as Lx) ? `\n\nMotto: ${en(c.motto as Lx)}` : ""}` });
    }
    if (b.block_type === "faculty") {
      const toppers = ((c.toppers as { exam?: Lx; name?: string; year?: string; score?: string }[]) ?? []).map((x) => ({ ...x, exam: x.exam ? en(x.exam) : undefined })).filter((x) => x.name && x.score);
      const wins = ((c.achievements as { year?: string; title: Lx }[]) ?? []).filter((x) => en(x.title));
      if (toppers.length || wins.length) add({ id: "site-results", topic: "exams", question: "How are the school's results?", keywords: ["result", "results", "toppers", "board", "achievements", "marks", "awards"],
        answer: [toppers.length ? `Recent toppers:\n${toppers.map((x) => `- ${x.name}, ${x.exam ?? ""}${x.year ? ` ${x.year}` : ""}: ${x.score}`).join("\n")}` : "",
          wins.length ? `Achievements:\n${wins.map((x) => `- ${x.year ? `${x.year}: ` : ""}${en(x.title)}`).join("\n")}` : ""].filter(Boolean).join("\n\n") });
      const staff = ((c.members as { name?: string; role?: Lx; subject?: Lx; qualification?: string }[]) ?? []).map((x) => ({ ...x, role: x.role ? en(x.role) : undefined, subject: x.subject ? en(x.subject) : undefined })).filter((x) => x.name);
      if (staff.length) out.push({ id: "site-faculty", topic: "general", audience: "public", keywords: ["teachers", "faculty", "staff", "qualified", "qualification"],
        question: "Who are the teachers?", answer: `Some of our faculty:\n${staff.slice(0, 8).map((x) => `- ${x.name}${x.role ? `, ${x.role}` : ""}${x.subject ? ` (${x.subject})` : ""}${x.qualification ? `, ${x.qualification}` : ""}`).join("\n")}` });
    }
    if (b.block_type === "principal_desk" && typeof c.name === "string" && c.name.trim()) {
      add({ id: "site-principal", topic: "general", question: "Who is the principal?", keywords: ["principal", "head of school"],
        answer: `${c.name.trim()} is the ${en(c.title as Lx) || "Principal"} of the school.` });
    }
  }
  return out;
}

const NOTICE_CAT: Record<string, string> = {
  admission: "admissions", admissions: "admissions", exam: "exam_schedule", exams: "exam_schedule", examination: "exam_schedule", results: "exam_results", result: "exam_results",
  holiday: "holiday", holidays: "holiday", event: "event", events: "event", sports: "sports_day", fees: "fee_reminder", fee: "fee_reminder", ptm: "ptm", transport: "transport", uniform: "uniform",
};
/** Website notice board and header announcements, as notices Aira can show (ids start with "site-"; they never decide "is school open"). */
export function noticesFromSiteBlocks(blocks: SiteBlockRow[], now = new Date()): PackNotice[] {
  const out: PackNotice[] = [];
  const day = istToday(now.getTime());
  for (const b of blocks) {
    if (b.enabled === false || !b.content || typeof b.content !== "object") continue;
    const c = b.content as Record<string, unknown>;
    if (b.block_type === "notice_board") {
      for (const n of ((c.notices as { id?: string; title: Lx; date?: string; url?: string; category?: string; pinned?: boolean; classes?: string[] }[]) ?? []).slice(0, 40)) {
        const title = en(n.title);
        if (!title) continue;
        const date = /^\d{4}-\d{2}-\d{2}$/.test(n.date ?? "") ? n.date! : day;
        const expires = new Date(new Date(`${date}T00:00:00Z`).getTime() + 120 * 86_400_000).toISOString();
        const classes = (n.classes ?? []).filter(Boolean);
        out.push({ id: `site-${n.id ?? out.length}`, title, body: classes.length ? `For Class ${classes.join(", ")}.` : "", category: NOTICE_CAT[(n.category ?? "").toLowerCase()] ?? "general",
          priority: n.pinned ? "important" : "normal", publish_at: `${date}T00:00:00Z`, expires_at: expires, audience_roles: ["all"], link_url: n.url && /^https:\/\//.test(n.url) ? n.url : null });
      }
    }
    if (b.block_type === "header") {
      ((c.announcements as Lx[]) ?? []).map(en).filter(Boolean).slice(0, 5).forEach((t, i) =>
        out.push({ id: `site-ann-${i}`, title: t, body: "", category: /meeting|ptm/i.test(t) ? "ptm" : "general", priority: "normal", publish_at: `${day}T00:00:00Z`, expires_at: null, audience_roles: ["all"] }));
    }
  }
  return out;
}
