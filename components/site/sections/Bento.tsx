import type { ReactNode } from "react";
import { tr, type BlockContent } from "@/lib/site/blocks";
import type { BentoDesign, BentoKind } from "@/lib/site/sections/catalog";
import { siteHref, type BlockEnv } from "../types";
import { CalendarDownload } from "./StudioClient";

/**
 * Admissions, events and clubs as bento grids, from the owner's studios (design/owner/*-bento.html): 56 layouts x 8
 * styles x 6 background graphics, in the school's palette and fonts. Tiles come only from the school's own content;
 * a tile with nothing to say is left out (its grid area stays empty on wide screens, and phones simply stack).
 */
type Tile = { cls?: "p" | "a" | "s"; body: ReactNode; wide?: boolean } | null;
const ICONS: Record<BentoKind, Record<string, string>> = {
  adm: { a: "M4 5h16v11H9l-5 4zM8 9h8M8 12h5", b: "M12 21s7-6 7-11a7 7 0 0 0-14 0c0 5 7 11 7 11zM12 8v4M10 10h4", c: "M4 20l4-1L19 8l-3-3L5 16zM14 7l3 3", d: "M3 12a9 9 0 1 0 18 0 9 9 0 1 0-18 0M8 12l3 3 5-6", e: "M4 6h16v14H4zM4 10h16M8 3v5M16 3v5", k: "M7 3h7l4 4v14H7zM14 3v4h4M10 12h5M10 16h5", f: "M12 4a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM5 21a7 7 0 0 1 14 0", g: "M5 4h4l2 5-3 2a12 12 0 0 0 5 5l2-3 5 2v4C10 20 4 13 5 4z" },
  events: { a: "M12 3l2.7 5.8 6.3.8-4.6 4.4 1.2 6.3L12 17.2 6.4 20.3 7.6 14 3 9.6l6.3-.8z", b: "M9 5a3 3 0 1 0 0 6 3 3 0 0 0 0-6zM3 20a6 6 0 0 1 12 0M16 5a3 3 0 0 1 0 6M18 15a6 6 0 0 1 3 5", c: "M9 3h6M10 3v6L4.5 19a2 2 0 0 0 1.8 3h11.4a2 2 0 0 0 1.8-3L14 9V3M7 15h10", d: "M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0zM17 5h3v2a3 3 0 0 1-3 3M7 5H4v2a3 3 0 0 0 3 3", g: "M4 6h16v14H4zM4 10h16M8 3v5M16 3v5" },
  clubs: { a: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18", b: "M9 18V5l11-2v13M9 18a3 3 0 1 1-6 0 3 3 0 0 1 6 0zM20 16a3 3 0 1 1-6 0 3 3 0 0 1 6 0z", c: "M5 8h14v11H5zM12 4v4M9 13h.01M15 13h.01M9 16h6M2 12v4M22 12v4", d: "M3 5h13v9H9l-4 3v-3H3zM16 9h5v8h-2v3l-3-3h-5v-3", e: "M12 3a9 9 0 1 0 0 18c2 0 2-2 1-3s0-3 2-3h3c2 0 3-1 3-3 0-5-4-9-9-9zM7 11h.01M10 7h.01M15 7h.01", g: "M4 5h16v11H9l-5 4zM9 9a3 3 0 0 1 6 0c0 2-3 2-3 3" },
};
const Ic = ({ d }: { d?: string }) => (d ? <svg className="ic" viewBox="0 0 24 24" aria-hidden><path d={d} /></svg> : null);
const List = ({ rows }: { rows: [string, string?][] }) => <ul>{rows.map(([l, r], i) => <li key={i}>{l}{r ? <b>{r}</b> : null}</li>)}</ul>;

function Grid({ kind, design, id, head, tiles }: { kind: BentoKind; design: BentoDesign; id: string; head: ReactNode; tiles: Record<string, Tile> }) {
  return (
    <section id={id} className={`dq-${kind} dq-bento`} data-layout={design.layout} data-sty={design.style} data-gfx={design.graphic} aria-labelledby={`${id}-h`}>
      <div className="bg" aria-hidden />
      <div className="wrap"><div className="g">
        <header className="t th h">{head}</header>
        {Object.entries(tiles).map(([k, t]) => t ? (
          <article key={k} className={`t t${k}${t.cls ? ` ${t.cls}` : ""}${k === "f" || k === "g" ? " g1" : ""}`}>{t.body}<Ic d={ICONS[kind][k]} /></article>
        ) : <div key={k} className={`t t${k} fill`} aria-hidden><Ic d={ICONS[kind][k]} /></div>)}
      </div></div>
    </section>
  );
}

export function AdmissionsBento({ c, header, design, env }: { c: BlockContent<"admissions">; header?: BlockContent<"header">; design: BentoDesign; env: BlockEnv }) {
  const t = (v: Parameters<typeof tr>[0]) => tr(v, env.lang), hi = env.lang === "hi";
  const steps = c.steps.map(t).filter(Boolean);
  if (steps.length < 2 && !c.ageCriteria.length) return null;
  const title = header?.admissionTicker ? t(header.admissionTicker) : hi ? "प्रवेश" : "Admissions";
  const step = (i: number, cls?: "p" | "s"): Tile => steps[i] ? { cls, body: <><div className="row"><span className="n">{i + 1}</span>{i === steps.length - 1 ? <span className="tag">{hi ? "अंतिम चरण" : "Final step"}</span> : null}</div><div><h3>{steps[i]}</h3></div></> } : null;
  return <Grid kind="adm" id="admissions" design={design}
    head={<><h2 id="admissions-h">{title}</h2><p>{t(c.eligibility)}</p></>}
    tiles={{
      a: step(0, "p"), b: step(1), c: step(2), d: step(3, "s"),
      e: c.classesOpen.length ? { body: <><h3>{hi ? "किन कक्षाओं में प्रवेश" : "Classes open"}</h3><List rows={c.classesOpen.map((x) => [x])} /></> } : null,
      k: c.feeOverview.length ? { body: <><h3>{hi ? "फ़ीस" : "Fee overview"}</h3><List rows={c.feeOverview.map((f) => [f.grade, tr(f.fee, hi ? "hi" : "en")])} /></> } : null,
      f: c.ageCriteria.length ? { cls: "a", body: <><h3>{hi ? "आयु" : "Age criteria"}</h3><List rows={c.ageCriteria.map((a) => [a.grade, tr(a.minAge, hi ? "hi" : "en")])} /></> } : null,
      g: { cls: "p", body: <><div><h3>{hi ? "प्रवेश कार्यालय से बात करें" : "Talk to the admissions office"}</h3>{header?.phone ? <p>{header.phone}</p> : null}</div><div><a className="btn" href={siteHref(env, "/#enquire")}>{hi ? "पूछताछ शुरू करें" : "Start an enquiry"}</a></div></> },
    }} />;
}

/** Dated notices from the website's notice board, as events: the newest four, a month calendar, holidays, the rest. */
export function EventsBento({ c, design, env }: { c: BlockContent<"notice_board">; design: BentoDesign; env: BlockEnv }) {
  const hi = env.lang === "hi";
  const items = c.notices.filter((n) => /^\d{4}-\d{2}-\d{2}$/.test(n.date)).map((n) => ({ date: n.date, title: tr(n.title, env.lang), cat: n.category ?? "" })).sort((a, b) => b.date.localeCompare(a.date));
  if (items.length < 2) return null;
  const fmt = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "UTC" }).split(" ");
  const holidays = items.filter((i) => /holiday|vacation|break/i.test(`${i.cat} ${i.title}`));
  const top = holidays.length ? 4 : 5, main = items.filter((i) => !holidays.includes(i)).slice(0, top), rest = items.filter((i) => !holidays.includes(i)).slice(top, top + 4);
  const ev = (i: number, cls?: "p" | "s"): Tile => { const e = main[i]; if (!e) return null; const [d, m] = fmt(e.date);
    return { cls, body: <><div className="row"><time className="date" dateTime={e.date}><b>{d}</b>{m}</time>{e.cat ? <span className="tag">{e.cat}</span> : null}</div><div><h3>{e.title}</h3></div></> }; };
  const month = main[0]!.date.slice(0, 7), first = new Date(`${month}-01T00:00:00Z`), days = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
  const lead = (first.getUTCDay() + 6) % 7, marked = new Set(items.filter((i) => i.date.startsWith(month)).map((i) => Number(i.date.slice(8))));
  return <Grid kind="events" id="events" design={design}
    head={<><h2 id="events-h">{hi ? "कार्यक्रम और कैलेंडर" : "Events and calendar"}</h2><p>{hi ? "विद्यालय की सूचनाओं से" : "The latest dates from the school's notice board."}</p></>}
    tiles={{
      // the large "k" slot holds the holidays; with none, it holds the first event so it never stands empty
      ...(holidays.length ? { a: ev(0, "p"), b: ev(1), c: ev(2), d: ev(3, "s") } : { k: ev(0, "p"), a: ev(1), b: ev(2), c: ev(3, "s"), d: ev(4) }),
      e: { body: <><h3>{first.toLocaleDateString("en-IN", { month: "long", year: "numeric", timeZone: "UTC" })}</h3><div className="cal">{["M", "T", "W", "T", "F", "S", "S"].map((d, i) => <span key={`h${i}`} className="h2">{d}</span>)}{Array.from({ length: lead }, (_, i) => <span key={`e${i}`} />)}{Array.from({ length: days }, (_, i) => <span key={i} className={marked.has(i + 1) ? "on" : undefined}>{i + 1}</span>)}</div></> },
      ...(holidays.length ? { k: { body: <><h3>{hi ? "छुट्टियाँ" : "Holidays and breaks"}</h3><List rows={holidays.slice(0, 4).map((h) => [h.title, fmt(h.date).join(" ")])} /></> } } : {}),
      f: rest.length ? { cls: "a", body: <><h3>{hi ? "पहले के" : "Earlier"}</h3><List rows={rest.map((h) => [h.title, fmt(h.date).join(" ")])} /></> } : null,
      g: { cls: "p", body: <><div><h3>{hi ? "हर तारीख़ पास रखें" : "Keep every date handy"}</h3><p>{hi ? "इन तारीख़ों को अपने फ़ोन के कैलेंडर में जोड़ें।" : "Save these dates to your phone's calendar."}</p></div><div><CalendarDownload school={env.tenantName} events={main.concat(rest).map((e) => ({ date: e.date, title: e.title }))} label={hi ? "कैलेंडर डाउनलोड करें" : "Download calendar"} /></div></> },
    }} />;
}

export function ClubsBento({ c, design, env }: { c: BlockContent<"academics">; design: BentoDesign; env: BlockEnv }) {
  const hi = env.lang === "hi";
  const clubs = c.activities.map((a) => ({ title: tr(a.title, env.lang), text: a.text ? tr(a.text, env.lang) : "", when: a.when, tags: a.tags }));
  if (clubs.length < 2) return null;
  const club = (i: number, cls?: "p" | "s"): Tile => { const k = clubs[i]; if (!k) return null;
    return { cls, body: <>{k.when ? <div className="row"><span className="tag">{k.when}</span></div> : null}<div><h3>{k.title}</h3>{k.text ? <p>{k.text}</p> : null}{k.tags.length ? <div className="chips">{k.tags.map((x) => <span key={x} className="tag">{x}</span>)}</div> : null}</div></> }; };
  return <Grid kind="clubs" id="clubs" design={design}
    head={<><h2 id="clubs-h">{hi ? "क्लब और सह-पाठ्यक्रम" : "Clubs and co-curriculars"}</h2><p>{hi ? "पढ़ाई के बाद हर बच्चे के लिए कुछ।" : "Something for every child after lessons."}</p></>}
    tiles={{ k: club(0, "p"), a: club(1), b: club(2), c: club(3, "s"), d: club(4), e: club(5), f: club(6), g: { cls: "p", body: <><div><h3>{hi ? "कौन सा क्लब ठीक रहेगा?" : "Not sure which club fits?"}</h3><p>{hi ? "विद्यालय आपकी मदद करेगा।" : "The school office can help your child choose."}</p></div><div><a className="btn" href={siteHref(env, "/#contact")}>{hi ? "विद्यालय से पूछें" : "Ask the school"}</a></div></> } }} />;
}
