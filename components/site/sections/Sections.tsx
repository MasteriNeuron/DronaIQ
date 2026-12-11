import type { ReactNode } from "react";
import { tr, type BlockContent, type Lang } from "@/lib/site/blocks";
import type { SectionDesign } from "@/lib/site/sections/catalog";

/**
 * The numbers strip, "why choose us" and facilities sections from the owner's design files (design/owner/), drawn with
 * the school's own palette and fonts (public/site-sections/). Content comes only from the school's blocks: hero stats,
 * academics "why" (or highlights), gallery facilities. Nothing is invented; a section with too little content is not
 * drawn. No inline styles (the CSP blocks them): per-item values travel in data-vars and SectionMotion sets them.
 */

const svg = (d: string, cls?: string) => <svg viewBox="0 0 24 24" aria-hidden className={cls} dangerouslySetInnerHTML={{ __html: d }} />;
const rep = (n: number, f: (i: number) => ReactNode) => Array.from({ length: n }, (_, i) => f(i));

// ---------------------------------------------------------------------------------------------- numbers strip
const NUM_ICONS = {
  people: '<circle cx="9" cy="8" r="3"/><path d="M3 20c0-3 3-5 6-5s6 2 6 5"/><circle cx="17" cy="9" r="2.5"/><path d="M16 14.5c3 0 5 1.5 5 4.5"/>',
  book: '<path d="M3 5h6a3 3 0 0 1 3 3v11a2 2 0 0 0-2-2H3z"/><path d="M21 5h-6a3 3 0 0 0-3 3v11a2 2 0 0 1 2-2h7z"/>',
  calendar: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>',
  check: '<circle cx="12" cy="12" r="9"/><path d="M8 12.5l3 3 5-6"/>',
};
const numIcon = (label: string) => /student|teacher|ratio|staff|faculty/i.test(label) ? NUM_ICONS.people : /year|since|legacy|establish/i.test(label) ? NUM_ICONS.calendar : /book|library/i.test(label) ? NUM_ICONS.book : NUM_ICONS.check;
const SPARK = [[34, 30, 26, 20, 12, 6], [30, 28, 22, 20, 12, 8], [36, 32, 30, 22, 16, 8], [28, 26, 20, 14, 10, 4]];

/** "98.4%" → 98.4 counted up with "%"; "25:1" or "1730XXX" are shown as they are. */
function splitValue(v: string): { to?: number; dec: number; text: string; suffix: string } {
  const m = /^([\d,]+(?:\.(\d+))?)(\+|%|\s+[A-Za-z]{1,8})?$/.exec(v.trim());
  if (!m) return { dec: 0, text: v, suffix: "" };
  return { to: Number(m[1]!.replace(/,/g, "")), dec: m[2]?.length ?? 0, text: m[1]!, suffix: (m[3] ?? "").trim() };
}

function numberViz(v: number, i: number, p: number, label: string): ReactNode {
  const c = (r: number) => +(6.2832 * r).toFixed(1);
  switch (v) {
    case 1: return <div className="rule" />;
    case 2: return <span className="ib">{svg(numIcon(label))}</span>;
    case 3: return <div className="bar"><i data-vars={`--w:${(p * 100).toFixed(1)}%`} /></div>;
    case 4: return null;
    case 5: return <svg className="rg" viewBox="0 0 64 64" aria-hidden><circle className="bg" cx="32" cy="32" r="26" /><circle className="fg" cx="32" cy="32" r="26" data-vars={`--o:${(163 * (1 - p)).toFixed(1)}`} /></svg>;
    case 6: return <div className="dm">{rep(20, (j) => <i key={j} className={j < Math.round(p * 20) ? "l" : undefined} />)}</div>;
    case 7: return <svg className="sp" viewBox="0 0 120 40" aria-hidden><polyline pathLength={1} points={SPARK[i % 4]!.map((y, k) => `${k * 24},${y}`).join(" ")} /></svg>;
    case 8: return <div className="mb">{rep(7, (k) => <i key={k} data-vars={`--h:${Math.min(100, 30 + k * 10 + ((i * 7 + k * 5) % 9) * 2)}%;transition-delay:${k * 70}ms`} />)}</div>;
    case 9: return <svg className="gg" viewBox="0 0 100 54" aria-hidden><path className="t" pathLength={1} d="M10 50A40 40 0 0 1 90 50" /><path className="f" pathLength={1} d="M10 50A40 40 0 0 1 90 50" data-vars={`--o:${(1 - p).toFixed(3)}`} /></svg>;
    case 10: return <span className="ib r">{svg(numIcon(label))}</span>;
    case 11: return <div className="sg">{rep(10, (j) => <i key={j} className={j < Math.round(p * 10) ? "l" : undefined} />)}</div>;
    case 12: return <div className="st">{rep(5, (j) => <i key={j} data-vars={`height:${12 + j * 8}px`} className={j < Math.ceil(p * 5) ? "l" : undefined} />)}</div>;
    case 13: { const a = [6, 10, 14, 8][i % 4]!; return <svg className="wv" viewBox="0 0 120 40" aria-hidden><path pathLength={1} d={`M0 20Q15 ${20 - a} 30 20T60 20T90 20T120 20`} /></svg>; }
    case 14: return <span className="tag">{label}</span>;
    case 15: return svg(numIcon(label), "wm");
    case 16: return <svg className="tr" viewBox="0 0 64 64" aria-hidden>{([[28, p, "var(--a)"], [21, p * 0.85, "var(--s)"], [14, p * 0.7, "var(--pop)"]] as const).flatMap(([r, f, col], k) => [
      <circle key={`b${k}`} className="bg" cx="32" cy="32" r={r} />,
      <circle key={`f${k}`} className="fg" cx="32" cy="32" r={r} data-vars={`stroke:${col};stroke-dasharray:${c(r)};--c:${c(r)};--o:${(c(r) * (1 - f)).toFixed(1)}`} />])}</svg>;
    case 17: return <div className="pie" data-vars={`--p:${p.toFixed(3)}`} />;
    case 18: return <div className="fd">{rep(5, (j) => <i key={j} className={j < Math.ceil(p * 5) ? "l" : undefined} data-vars={`transition-delay:${j * 120}ms`} />)}</div>;
    case 19: return <div className="blob" />;
    default: return <div className="rule rule--wide" />;
  }
}

export function NumbersStrip({ stats, design, lang, school }: { stats: BlockContent<"hero">["stats"]; design: SectionDesign; lang: Lang; school: string }) {
  if (stats.length < 2) return null;
  const hi = lang === "hi";
  return (
    <div className="dqn" data-layout={design.layout} data-viz={design.visual}>
      <section className="nums" aria-label={hi ? "एक नज़र में" : "At a glance"}>
        <div className="hd"><h2>{hi ? `${school}: एक नज़र में` : `${school} at a glance`}</h2></div>
        <div className="panel">
          {stats.map((s, i) => {
            const label = tr(s.label, lang), v = splitValue(s.value);
            // a proportion is drawn only for a real percentage; otherwise the visual is decorative and full
            const p = v.suffix === "%" && v.to !== undefined ? Math.min(1, v.to / 100) : 1;
            const viz = numberViz(design.visual, i, p, label);
            return (
              <div className="cell" key={i}>
                <div className="viz">{viz}</div>
                <div className="txt">
                  <div className={v.to !== undefined ? "n" : "n t"}>{v.to !== undefined ? <span data-to={v.to} data-dec={v.dec}>{v.text}</span> : <span>{v.text}</span>}{v.suffix ? <small>{v.suffix}</small> : null}</div>
                  <div className="l">{label}</div>
                </div>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------- why choose us
const WHY_ICONS = ['<circle cx="9" cy="8" r="3"/><path d="M3 20c0-3 3-5 6-5s6 2 6 5"/><circle cx="17" cy="9" r="2.5"/><path d="M16 14.5c3 0 5 1.5 5 4.5"/>',
  '<path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z"/><path d="M9 12l2 2 4-4"/>',
  '<path d="M9 18h6M10 21h4M12 3a6 6 0 0 0-4 10.5c.6.6 1 1.3 1 2.5h6c0-1.2.4-1.9 1-2.5A6 6 0 0 0 12 3z"/>',
  '<path d="M2 9l10-5 10 5-10 5z"/><path d="M6 11v5c0 1.5 3 3 6 3s6-1.5 6-3v-5"/>',
  '<path d="M3 20h18M6 20v-7M11 20V6M16 20v-10"/>',
  '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18"/>'];
const WHY_CARD = [1, 4, 10, 14, 15, 16, 18, 19, 20], WHY_ROW = [2, 8, 9, 11], WHY_BAND = [6, 13];

function whyViz(v: number, i: number, title: string): ReactNode {
  const ic = svg(WHY_ICONS[i % WHY_ICONS.length]!);
  const box = (k: string) => <span className={`v ${k}`}>{ic}</span>;
  const n = String(i + 1).padStart(2, "0");
  switch (v) {
    case 1: return box("tile"); case 2: return box("circ"); case 3: return box("grad"); case 4: return box("halo");
    case 5: return svg(WHY_ICONS[i % WHY_ICONS.length]!, "wm");
    case 6: return <span className="stat">{n}</span>;
    case 7: return <span className="tg">{ic}{title}</span>;
    case 8: return <><span className="v bare">{ic}</span><span className="rl" /></>;
    case 9: return box("hex"); case 10: return box("dark"); case 11: return box("dotb");
    case 12: return <span className="v tile rel">{ic}<span className="ck">{svg('<path d="M5 12.5l4.5 4.5L19 7"/>')}</span></span>;
    case 13: return box("duo"); case 14: return box("glw"); case 15: return <span className="v bare">{ic}</span>; case 16: return box("off");
    case 17: return <span className="lay"><i /><span className="v">{ic}</span></span>;
    case 18: return <><span className="stat sm">{n}</span><div className="pb"><i data-vars="--w:100%" /></div></>;
    case 19: return <div className="art">{ic}</div>;
    default: return null;
  }
}

export function WhySection({ items, design, lang, school }: { items: { title: string; text?: string }[]; design: SectionDesign; lang: Lang; school: string }) {
  if (items.length < 3) return null;
  const L = design.layout, hi = lang === "hi";
  return (
    <div className="dqw" data-layout={L} data-viz={design.visual} data-card={WHY_CARD.includes(L) ? 1 : 0} data-row={WHY_ROW.includes(L) ? 1 : 0} data-band={WHY_BAND.includes(L) ? 1 : 0}>
      <section className="sec" aria-labelledby="dqw-h">
        <div className="hd2"><h2 id="dqw-h">{hi ? `परिवार ${school} को क्यों चुनते हैं` : `Why families choose ${school}`}</h2></div>
        <div className="grid">
          {items.slice(0, 6).map((it, i) => (
            <article className="it" key={i} tabIndex={L === 7 ? 0 : undefined}>
              <div className={`vz${design.visual === 5 ? " z" : ""}`}>{whyViz(design.visual, i, it.title)}</div>
              <div className="tx"><div className="big">{String(i + 1).padStart(2, "0")}</div><h3>{it.title}</h3>{it.text ? <p>{it.text}</p> : null}</div>
            </article>
          ))}
        </div>
      </section>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------- facilities
const FAC_ICONS: [RegExp, string][] = [
  [/lab|science|chem|physic|bio/i, '<path d="M9 3h6M10 3v6L4.5 19a2 2 0 0 0 1.8 3h11.4a2 2 0 0 0 1.8-3L14 9V3M7 15h10"/>'],
  [/computer|robot|ict|tinker|coding/i, '<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/>'],
  [/library|book|read/i, '<path d="M3 5h6a3 3 0 0 1 3 3v11a2 2 0 0 0-2-2H3z"/><path d="M21 5h-6a3 3 0 0 0-3 3v11a2 2 0 0 1 2-2h7z"/>'],
  [/sport|ground|play|swim|court/i, '<path d="M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0zM17 5h3v2a3 3 0 0 1-3 3M7 5H4v2a3 3 0 0 0 3 3"/>'],
  [/smart|class|room/i, '<path d="M3 4h18v12H3zM12 16v4M8 20h8M7 11l3-3 3 3 4-4"/>'],
  [/bus|transport|van/i, '<path d="M4 5h16v11H4zM4 11h16M7 19v-3M17 19v-3M7 14h.01M17 14h.01"/>'],
  [/audit|music|hall|stage|art/i, '<path d="M12 3a3 3 0 0 0-3 3v5a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3zM6 11a6 6 0 0 0 12 0M12 17v4M8 21h8"/>'],
  [/medic|health|nurse|infirm/i, '<path d="M9 3h6v6h6v6h-6v6H9v-6H3V9h6z"/>'],
];
const facIcon = (label: string) => FAC_ICONS.find(([re]) => re.test(label))?.[1] ?? '<path d="M3 21h18M5 21V8l7-5 7 5v13M9 21v-6h6v6"/>';
const FAC_CARD = [1, 4, 11, 12, 14, 15, 16, 20], FAC_OVER = [3, 6, 7, 8], FAC_BAND = [13, 18];

export function FacilitiesSection({ items, heading, design, lang }: { items: { label: string; summary: string }[]; heading?: string; design: SectionDesign; lang: Lang }) {
  if (items.length < 3) return null;
  const L = design.layout, hi = lang === "hi";
  return (
    <div className="dqf" data-layout={L} data-viz={design.visual} data-card={FAC_CARD.includes(L) ? 1 : 0} data-band={FAC_BAND.includes(L) ? 1 : 0}>
      <section className="sec" aria-labelledby="dqf-h">
        <div className="hd2"><h2 id="dqf-h">{heading || (hi ? "सुविधाएँ" : "Facilities built for learning")}</h2></div>
        <div className="grid">
          {items.slice(0, 8).map((f, i) => (
            <article key={i} className={`it${FAC_OVER.includes(L) || (L === 2 && i === 0) ? " ov" : ""}`} tabIndex={L === 7 || L === 8 ? 0 : undefined}>
              <div className={`ph g${i % 8}`}>{svg(facIcon(f.label))}</div>
              <div className="tx"><h3>{f.label}</h3>{f.summary ? <p>{f.summary}</p> : null}</div>
            </article>
          ))}
        </div>
      </section>
    </div>
  );
}

/** Content for the sections, from the school's own blocks. */
export function whyItems(academics: BlockContent<"academics"> | undefined, hero: BlockContent<"hero"> | undefined, lang: Lang) {
  if (academics?.why.length) return academics.why.map((w) => ({ title: tr(w.title, lang), text: w.text ? tr(w.text, lang) : undefined }));
  const titles = [...(hero?.highlights ?? []), ...(academics?.highlights ?? [])].map((h) => tr(h, lang)).filter(Boolean);
  return [...new Set(titles)].map((title) => ({ title }));
}
