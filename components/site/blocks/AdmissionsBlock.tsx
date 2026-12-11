import type { BlockContent } from "@/lib/site/blocks";
import { tr } from "@/lib/site/blocks";
import type { BlockEnv } from "../types";
import { EnquiryForm } from "./EnquiryForm";

export function AdmissionsBlock({ c, env }: { c: BlockContent<"admissions">; env: BlockEnv }) {
  const t = (v: Parameters<typeof tr>[0]) => tr(v, env.lang);
  return (
    <section id="admissions" className="mx-auto max-w-6xl px-4 py-14" aria-labelledby="adm-h">
      <h2 id="adm-h" className="text-2xl font-semibold text-primary">{env.lang === "hi" ? "प्रवेश" : "Admissions"}</h2>
      <div className="mt-5 grid gap-6 md:grid-cols-2">
        <div className="surface-paper p-6">
          <p>{t(c.eligibility)}</p>
          {c.ageCriteria.length > 0 && <table className="mt-4 w-full text-sm"><caption className="sr-only">Age criteria</caption><tbody>{c.ageCriteria.map((a) => <tr key={a.grade} className="border-t border-line"><th scope="row" className="py-2 text-left font-medium">{a.grade}</th><td className="py-2">{t(a.minAge)}</td></tr>)}</tbody></table>}
          {c.feeOverview.length > 0 && <table className="mt-4 w-full text-sm"><caption className="mb-1 text-left font-medium">Fee overview</caption><tbody>{c.feeOverview.map((a) => <tr key={a.grade} className="border-t border-line"><th scope="row" className="py-2 text-left font-medium">{a.grade}</th><td className="py-2">{t(a.fee)}</td></tr>)}</tbody></table>}
          <ol className="mt-4 list-decimal space-y-1 pl-5">{c.steps.map((s, i) => <li key={i}>{t(s)}</li>)}</ol>
        </div>
        <EnquiryForm env={env} classes={c.classesOpen} />
      </div>
    </section>
  );
}
