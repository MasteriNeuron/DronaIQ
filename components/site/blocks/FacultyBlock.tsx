import type { BlockContent } from "@/lib/site/blocks";
import { tr } from "@/lib/site/blocks";
import type { BlockEnv } from "../types";

export function FacultyBlock({ c, env }: { c: BlockContent<"faculty">; env: BlockEnv }) {
  return (
    <section id="faculty" className="mx-auto max-w-6xl px-4 py-14" aria-labelledby="fac-h">
      <h2 id="fac-h" className="text-2xl font-semibold text-primary">{env.lang === "hi" ? "शिक्षक" : "Faculty & Achievements"}</h2>
      {c.toppers.length > 0 && (
        <div id="toppers" className="mt-6">
          <h3 className="text-lg font-semibold">{env.lang === "hi" ? "बोर्ड टॉपर्स" : "Board Toppers"}</h3>
          <ul className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {c.toppers.map((x, i) => (
              <li key={i} className="surface-spotlight p-4 text-center"><p className="font-display text-3xl text-accent">{x.score}</p><p className="mt-1 font-medium">{x.name}</p><p className="text-xs text-muted">{tr(x.exam, env.lang)} · {x.year}{x.note ? ` · ${tr(x.note, env.lang)}` : ""}</p></li>
            ))}
          </ul>
        </div>
      )}
      <ul className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-3" aria-label="Faculty">
        {c.members.map((m, i) => (
          <li key={i} className="surface-spotlight p-4"><p className="font-medium">{m.name}</p><p className="text-sm text-muted">{tr(m.role, env.lang)}{m.subject ? ` · ${tr(m.subject, env.lang)}` : ""}</p>{m.qualification && <p className="mt-1 text-xs">{m.qualification}</p>}</li>
        ))}
      </ul>
      {c.achievements.length > 0 && <ul className="mt-8 space-y-2">{c.achievements.map((a, i) => <li key={i} className="flex gap-3"><span className="font-display text-accent">{a.year}</span><span>{tr(a.title, env.lang)}</span></li>)}</ul>}
    {c.testimonials.length > 0 && (
        <div id="testimonials" className="mt-10">
          <h3 className="text-lg font-semibold">{env.lang === "hi" ? "अभिभावकों के विचार" : "What parents say"}</h3>
          <ul className="mt-3 grid gap-4 md:grid-cols-3">
            {c.testimonials.map((x, i) => (
              <li key={i} className="surface-paper p-5"><blockquote><p className="leading-relaxed">&ldquo;{tr(x.quote, env.lang)}&rdquo;</p><footer className="mt-3 text-sm text-muted">{tr(x.name, env.lang)}{x.relation ? `, ${tr(x.relation, env.lang)}` : ""}</footer></blockquote></li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
