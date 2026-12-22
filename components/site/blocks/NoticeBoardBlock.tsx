import type { BlockContent } from "@/lib/site/blocks";
import { tr } from "@/lib/site/blocks";
import { safeHref } from "@/lib/security/safeHref";
import { qs, type BlockEnv } from "../types";

const TABS = ["Admissions", "Exams", "Holidays"] as const;
const NEW_DAYS = 7;
const DAY = 86_400_000;

/** Tabs are plain links (?category=…), server-rendered; with scripts, SoftSwap swaps only this section. */
export function NoticeBoardBlock({ c, env, now = new Date() }: { c: BlockContent<"notice_board">; env: BlockEnv; now?: Date }) {
  const extra = [...new Set(c.notices.map((n) => n.category))].filter((x) => !TABS.some((t) => t.toLowerCase() === x.toLowerCase()));
  const cats = [...TABS, ...extra];
  const classes = [...new Set(c.notices.flatMap((n) => n.classes))];
  const cat = env.query.category, cls = env.query.class;
  const shown = c.notices
    .filter((n) => (!cat || n.category.toLowerCase() === cat.toLowerCase()) && (!cls || n.classes.length === 0 || n.classes.includes(cls)))
    .sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.date.localeCompare(a.date));
  const isNew = (d: string) => { const age = now.getTime() - Date.parse(`${d}T00:00:00Z`); return age >= -DAY && age <= NEW_DAYS * DAY; };
  const chip = (label: string, patch: Record<string, string | undefined>, on: boolean) => (
    <a key={label} data-soft={Object.keys(patch)[0]} href={`${qs(env, patch)}#notices`} role="tab" aria-selected={on} aria-current={on || undefined}
       className={`dq-press rounded-full border px-4 py-1.5 text-sm ${on ? "border-primary bg-primary text-on-primary" : "border-line"}`}>{label}</a>
  );
  return (
    <section id="notices" className="mx-auto max-w-6xl px-4 py-14" aria-labelledby="notice-h">
      <h2 id="notice-h" className="text-2xl font-semibold text-primary">{env.lang === "hi" ? "सूचना पट्ट" : "Notice Board & Circulars"}</h2>
      <div role="tablist" className="mt-4 flex flex-wrap gap-2" aria-label="Filter by category">
        {chip("All", { category: undefined }, !cat)}{cats.map((x) => chip(x, { category: x }, cat?.toLowerCase() === x.toLowerCase()))}
      </div>
      {classes.length > 0 && <div className="mt-2 flex flex-wrap gap-2" aria-label="Filter by class">{classes.length > 0 && chip("All classes", { class: undefined }, !cls)}{classes.map((x) => chip(x, { class: x }, cls === x))}</div>}
      <ul className="mt-5 divide-y divide-line surface-paper">
        {shown.length === 0 && <li className="p-4 text-muted">No notices.</li>}
        {shown.map((n) => (
          <li key={n.id} className="flex flex-wrap items-center gap-3 p-4">
            {n.pinned && <span className="rounded bg-accent px-2 py-0.5 text-xs text-on-accent">Pinned</span>}
            {isNew(n.date) && <span className="rounded bg-red-600 px-2 py-0.5 text-xs font-semibold text-white">NEW</span>}
            <time className="text-sm text-muted" dateTime={n.date}>{n.date}</time>
            <span className="rounded border border-line px-2 py-0.5 text-xs">{n.category}</span>
            <span className="min-w-48 flex-1">{tr(n.title, env.lang)}</span>
            {n.url && <a className="text-sm underline" href={safeHref(n.url)} rel="noopener">PDF</a>}
          </li>
        ))}
      </ul>
    </section>
  );
}
