import type { BlockContent } from "@/lib/site/blocks";
import { tr } from "@/lib/site/blocks";
import { qs, type BlockEnv } from "../types";

/** Tabs are plain links (?stage=…), server-rendered; with scripts, SoftSwap swaps only this section (no page reload). */
export function AcademicsBlock({ c, env }: { c: BlockContent<"academics">; env: BlockEnv }) {
  const active = c.stages.find((s) => s.id === env.query.stage) ?? c.stages[0]!;
  return (
    <section id="academics" className="mx-auto max-w-6xl px-4 py-14" aria-labelledby="acad-h">
      <h2 id="acad-h" className="text-2xl font-semibold text-primary">{env.lang === "hi" ? "शैक्षणिक" : "Academics"}</h2>
      <div role="tablist" aria-label="Stages" className="mt-5 flex flex-wrap gap-2">
        {c.stages.map((s) => (
          <a key={s.id} data-soft="stage" role="tab" aria-selected={s.id === active.id} href={`${qs(env, { stage: s.id })}#academics`}
             className={`dq-press rounded-full border px-4 py-1.5 text-sm ${s.id === active.id ? "border-primary bg-primary text-on-primary" : "border-line"}`}>
            {tr(s.label, env.lang)}
          </a>
        ))}
      </div>
      <div role="tabpanel" className="surface-paper mt-5 p-6">
        {active.grades && <p className="text-sm font-medium text-accent">{active.grades}</p>}
        {active.summary && <p className="mt-1">{tr(active.summary, env.lang)}</p>}
        <ul className="mt-4 flex flex-wrap gap-2 text-sm">{active.subjects.map((s, i) => <li key={i} className="rounded-md bg-bg px-2.5 py-1 border border-line">{tr(s, env.lang)}</li>)}</ul>
      </div>
      {c.highlights.length > 0 && <ul className="mt-6 grid gap-3 md:grid-cols-2">{c.highlights.map((h, i) => <li key={i} className="surface-spotlight p-4">{tr(h, env.lang)}</li>)}</ul>}
    </section>
  );
}
