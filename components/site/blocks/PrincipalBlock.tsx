import Image from "next/image";
import type { BlockContent } from "@/lib/site/blocks";
import { tr } from "@/lib/site/blocks";
import { publicMediaUrl } from "@/lib/site/mediaUrl";
import type { BlockEnv } from "../types";

export function PrincipalBlock({ c, env }: { c: BlockContent<"principal_desk">; env: BlockEnv }) {
  const img = publicMediaUrl(env.tenantId, c.portraitKey);
  return (
    <section id="principal" className="mx-auto max-w-6xl px-4 py-14" aria-labelledby="principal-h">
      <div className="surface-spotlight grid gap-8 p-8 md:grid-cols-[220px_1fr]">
        <div className="flex flex-col items-center gap-3 text-center">
          {img ? <Image src={img} alt={c.name} width={200} height={240} className="rounded-xl object-cover" loading="lazy" /> :
            <div aria-hidden className="grid h-40 w-40 place-items-center rounded-full bg-primary font-display text-5xl text-on-primary">{c.name.replace(/^(Dr\.?|Mr\.?|Mrs\.?|Ms\.?)\s+/i, "").charAt(0)}</div>}
          <p className="font-medium">{c.name}</p><p className="text-sm text-muted">{c.title}</p>
        </div>
        <div>
          <h2 id="principal-h" className="text-2xl font-semibold text-primary">{env.lang === "hi" ? "प्रधानाचार्य का संदेश" : "From the Principal's Desk"}</h2>
          <p className="mt-4 whitespace-pre-line leading-relaxed">{tr(c.message, env.lang)}</p>
          {c.credentials.length > 0 && <ul className="mt-5 flex flex-wrap gap-2 text-sm">{c.credentials.map((x, i) => <li key={i} className="rounded-full border border-line px-3 py-1">{x}</li>)}</ul>}
          {(c.vision || c.mission) && (
            <dl className="mt-6 grid gap-4 sm:grid-cols-2">
              {c.vision && <div className="rounded-lg border border-line p-4"><dt className="text-xs font-semibold uppercase tracking-wide text-accent">{env.lang === "hi" ? "दृष्टि" : "Vision"}</dt><dd className="mt-1 text-sm">{tr(c.vision, env.lang)}</dd></div>}
              {c.mission && <div className="rounded-lg border border-line p-4"><dt className="text-xs font-semibold uppercase tracking-wide text-accent">{env.lang === "hi" ? "ध्येय" : "Mission"}</dt><dd className="mt-1 text-sm">{tr(c.mission, env.lang)}</dd></div>}
            </dl>
          )}
          {c.leadership.length > 0 && (
            <ul className="mt-6 grid gap-3 sm:grid-cols-2" aria-label="Leadership">
              {c.leadership.map((l, i) => <li key={i} className="rounded-lg bg-bg p-3"><p className="font-medium">{l.name}</p><p className="text-sm text-muted">{l.role}</p>{l.bio && <p className="mt-1 text-xs">{tr(l.bio, env.lang)}</p>}</li>)}
            </ul>
          )}
        </div>
      </div>
    </section>
  );
}
