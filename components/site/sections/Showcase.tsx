import { Bell, Eye, FileText, Medal, Target, Trophy } from "lucide-react";
import { tr, type BlockContent, type Lang } from "@/lib/site/blocks";
import { safeHref } from "@/lib/security/safeHref";
import type { StudioDesign } from "@/lib/site/sections/catalog";
import type { BlockEnv } from "../types";
import { categoryLabel } from "./Studio2";

/*
 * Two sections built from content the school already enters (nothing is invented here):
 *  - MissionVision: the principal's desk vision and mission as their own section.
 *  - AchievementsBoard: the latest notices beside the board toppers, grouped by class.
 * 10 layouts (data-l) x 6 finishes (data-f) each, styled by public/site-sections/showcase.css. No client script.
 */

const attrs = (d: StudioDesign) => ({ "data-l": d.layout + 1, "data-f": d.finish });

export function MissionVision({ c, design, env }: { c: BlockContent<"principal_desk">; design: StudioDesign; env: BlockEnv }) {
  const hi = env.lang === "hi";
  const mission = c.mission ? tr(c.mission, env.lang) : "", vision = c.vision ? tr(c.vision, env.lang) : "";
  if (!mission && !vision) return null;
  const cards = [
    mission ? { k: "m", Icon: Target, n: "01", title: hi ? "हमारा लक्ष्य" : "Our mission", text: mission } : null,
    vision ? { k: "v", Icon: Eye, n: "02", title: hi ? "हमारी दृष्टि" : "Our vision", text: vision } : null,
  ].filter((x): x is NonNullable<typeof x> => x !== null);
  return (
    <section id="mission" className="dq-mv" {...attrs(design)} aria-labelledby="mv-h">
      <div className="mx">
        <h2 id="mv-h">{hi ? <>हमारा <em>लक्ष्य</em> और <em>दृष्टि</em></> : <>Our <em>mission</em> &amp; <em>vision</em></>}</h2>
        <div className="row" data-n={cards.length}>
          {cards.map(({ k, Icon, n, title, text }) => (
            <article key={k} className="cd" data-k={k}>
              <span className="ic" aria-hidden><Icon /></span>
              <span className="no" aria-hidden>{n}</span>
              <h3>{title}</h3>
              <p>{text}</p>
            </article>
          ))}
        </div>
      </div>
    </section>
  );
}

const ROMAN: Record<string, number> = { I: 1, II: 2, III: 3, IV: 4, V: 5, VI: 6, VII: 7, VIII: 8, IX: 9, X: 10, XI: 11, XII: 12 };
/** "Class XII Science" -> { cls: "XII", rest: "Science" }; "कक्षा X" -> { cls: "X" }. Anything else has no class. */
function classOf(label: string): { cls?: string; rest: string } {
  const m = /^(?:class|grade|कक्षा)\s+([IVX]{1,4}|\d{1,2})\b\s*[-–·,]?\s*(.*)$/i.exec(label.trim());
  return m ? { cls: m[1]!.toUpperCase(), rest: m[2]!.trim() } : { rest: label.trim() };
}
const rank = (cls?: string) => (cls ? ROMAN[cls] ?? Number(cls) : 99);

export interface TopperGroup { key: string; title: string; items: { name: string; score: string; year: string; detail: string }[] }
/** Toppers grouped by class, lowest class first (Class X before Class XII); toppers with no class form one "Board toppers" group. */
export function groupToppers(toppers: BlockContent<"faculty">["toppers"], lang: Lang): TopperGroup[] {
  const hi = lang === "hi";
  const groups = new Map<string, TopperGroup & { r: number }>();
  for (const t of toppers) {
    // group on the English label so both languages group the same way; show the chosen language
    const en = classOf(tr(t.exam, "en")), shown = classOf(tr(t.exam, lang));
    const key = en.cls ?? "_";
    const g = groups.get(key) ?? { key, r: rank(en.cls), items: [],
      title: en.cls ? (hi ? `कक्षा ${en.cls} के टॉपर्स` : `Class ${en.cls} toppers`) : (hi ? "बोर्ड टॉपर्स" : "Board toppers") };
    g.items.push({ name: t.name, score: t.score, year: t.year, detail: [en.cls ? shown.rest : tr(t.exam, lang), t.note ? tr(t.note, lang) : ""].filter(Boolean).join(" · ") });
    groups.set(key, g);
  }
  return [...groups.values()].sort((a, b) => a.r - b.r).map((g) => ({ key: g.key, title: g.title, items: g.items }));
}

const MON = { en: ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"], hi: ["जन", "फ़र", "मार्च", "अप्रै", "मई", "जून", "जुला", "अग", "सित", "अक्टू", "नव", "दिस"] };
const dateOf = (d: string, lang: Lang) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return d;
  const x = new Date(`${d}T00:00:00Z`);
  return `${String(x.getUTCDate()).padStart(2, "0")} ${MON[lang][x.getUTCMonth()]} ${x.getUTCFullYear()}`;
};

/** In place of the notice board: every notice (the panel scrolls), next to the toppers grouped by class. */
export function AchievementsBoard({ notices, faculty, design, env }: { notices: BlockContent<"notice_board">; faculty?: BlockContent<"faculty">; design: StudioDesign; env: BlockEnv }) {
  const hi = env.lang === "hi";
  const list = notices.notices.slice().sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.date.localeCompare(a.date));
  const groups = groupToppers(faculty?.toppers ?? [], env.lang).slice(0, 3);
  if (!list.length && !groups.length) return null;
  return (
    <section id="notices" className="dq-achv" {...attrs(design)} aria-labelledby="achv-h">
      <div className="mx">
        <h2 id="achv-h">{hi ? <>समाचार और <em>उपलब्धियाँ</em></> : <>News &amp; <em>achievements</em></>}</h2>
        <div className="row" data-n={(list.length ? 1 : 0) + groups.length}>
          {list.length ? (
            <article className="cd nb" data-k="n">
              <h3 className="hd"><Bell aria-hidden />{hi ? "सूचना पट्ट" : "Notice board"}</h3>
              <ul className="ls" tabIndex={0} aria-label={hi ? "सभी सूचनाएँ" : "All notices"}>
                {list.map((n) => (
                  <li key={n.id}>
                    <time dateTime={n.date}>{dateOf(n.date, env.lang)}</time>
                    {n.pinned ? <span className="pin">{hi ? "प्रमुख" : "Pinned"}</span> : null}
                    <span className="cat">{categoryLabel(n.category, hi)}</span>
                    <p>{tr(n.title, env.lang)}</p>
                    {n.url ? <a className="pdf" href={safeHref(n.url)} rel="noopener"><FileText aria-hidden />PDF</a> : null}
                  </li>
                ))}
              </ul>
            </article>
          ) : null}
          {groups.map((g, gi) => (
            <article key={g.key} className="cd tp" data-k={gi === 0 ? "a" : gi === 1 ? "b" : "c"} id={gi === 0 ? "toppers" : undefined}>
              <h3 className="hd">{gi === 0 ? <Trophy aria-hidden /> : <Medal aria-hidden />}{g.title}</h3>
              <ol className="ls">
                {g.items.map((t, i) => (
                  <li key={i}><b className="sc">{t.score}</b><span className="nm">{t.name}</span><span className="dt">{[t.detail, t.year].filter(Boolean).join(" · ")}</span></li>
                ))}
              </ol>
            </article>
          ))}
        </div>
      </div>
    </section>
  );
}
