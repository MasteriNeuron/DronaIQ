import Image from "next/image";
import { tr, type BlockContent } from "@/lib/site/blocks";
import type { StudioDesign } from "@/lib/site/sections/catalog";
import { selectGalleryItems } from "@/lib/gallery/items";
import { siteImageUrl } from "@/lib/site/mediaUrl";
import { safeHref, whatsappLink } from "@/lib/security/safeHref";
import { SITE_URL } from "@/lib/marketing/site";
import { qs, siteHref, type BlockEnv, schoolLoginHref } from "../types";
import { EnquiryForm } from "../blocks/EnquiryForm";
import { Lightbox, TabBar, TopbarTicker } from "./Studio2Client";

/**
 * Seven sections drawn from the owner's 60-design files (design/owner/): principal's desk, academics, notice board,
 * admissions and enquiry form, faculty, photo gallery and top bar. Each shows only what the school itself entered:
 * no sample names, scores, quotes or photos.
 */

const initial = (name: string) => name.replace(/^(Dr\.?|Mr\.?|Mrs\.?|Ms\.?)\s+/i, "").charAt(0);
const attrs = (d: StudioDesign) => ({ "data-l": d.layout + 1, "data-f": d.finish });
const Svg = ({ d, className }: { d: string[]; className?: string }) => (
  <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{d.map((p, i) => <path key={i} d={p} />)}</svg>
);
const QUOTE = ["M16 3a2 2 0 0 0-2 2v6a2 2 0 0 0 2 2 1 1 0 0 1 1 1v1a2 2 0 0 1-2 2 1 1 0 0 0-1 1v2a1 1 0 0 0 1 1 6 6 0 0 0 6-6V5a2 2 0 0 0-2-2z", "M5 3a2 2 0 0 0-2 2v6a2 2 0 0 0 2 2 1 1 0 0 1 1 1v1a2 2 0 0 1-2 2 1 1 0 0 0-1 1v2a1 1 0 0 0 1 1 6 6 0 0 0 6-6V5a2 2 0 0 0-2-2z"];
const EYE = ["M2.06 12.35a1 1 0 0 1 0-.7 10.75 10.75 0 0 1 19.88 0 1 1 0 0 1 0 .7 10.75 10.75 0 0 1-19.88 0", "M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z"];
const TARGET = ["M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20z", "M12 6a6 6 0 1 0 0 12 6 6 0 0 0 0-12z", "M12 10a2 2 0 1 0 0 4 2 2 0 0 0 0-4z"];
const CHECK = ["M9 11l3 3L22 4", "M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"];

/** A form that sends the visitor back to this page with one query value changed; with scripts, SoftSwap swaps only the section. */
function Pick({ env, name, hash, className, role, label, children }: { env: BlockEnv; name: string; hash: string; className: string; role?: string; label?: string; children: React.ReactNode }) {
  const keep = Object.entries(env.query).filter(([k, v]) => v && k !== name);
  return (
    <form method="get" data-soft={name} action={`${env.basePath}#${hash}`} className={className} role={role} aria-label={label}>
      {keep.map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
      {children}
    </form>
  );
}

/** Accent tone for a notice category: the same category always gets the same soft colour (public/site-sections/soft.css). */
const TONES = ["b", "l", "g", "y", "p"] as const;
export function categoryTone(cat: string): string {
  const c = cat.toLowerCase();
  if (/admi|enrol|प्रवेश/.test(c)) return "g";
  if (/exam|test|result|assess|परीक्षा|परिणाम/.test(c)) return "y";
  if (/holi|vacat|clos|break|leave|अवकाश|छुट्टी/.test(c)) return "p";
  if (/event|celebr|fest|function|sport|annual|उत्सव|कार्यक्रम/.test(c)) return "l";
  if (/fee|payment|शुल्क/.test(c)) return "o";
  let h = 0; for (const ch of c) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return TONES[h % TONES.length]!;
}
const STAGE_TONES = ["y", "g", "b", "p", "l", "o"] as const;

// ------------------------------------------------------------------------------------------- principal's desk
export function PrincipalStudio({ c, design, env }: { c: BlockContent<"principal_desk">; design: StudioDesign; env: BlockEnv }) {
  const img = siteImageUrl(env.tenantId, c.portraitKey);
  const hi = env.lang === "hi";
  const title = hi ? "प्रधानाचार्य का संदेश" : "From the Principal's Desk";
  return (
    <div className="dq-desk" {...attrs(design)}>
      <section className="pr" id="principal" aria-labelledby="principal-h"><div className="in">
        <figure className="ph"><div className="frame">
          {img ? <Image src={img} alt={c.name} fill sizes="(min-width:768px) 360px, 80vw" loading="lazy" /> : <div className="init" aria-hidden>{initial(c.name)}</div>}
        </div><figcaption><b>{c.name}</b><span>{tr(c.title, env.lang)}</span></figcaption></figure>
        <div className="copy"><p className="kick">{title}</p><h2 id="principal-h" className="sr-only">{title}</h2>
          <blockquote className="q"><Svg d={QUOTE} /><p>{tr(c.message, env.lang)}</p></blockquote>
          {c.credentials.length > 0 ? <ul className="tags">{c.credentials.map((x, i) => <li key={i}>{tr(x, env.lang)}</li>)}</ul> : null}
          {c.vision || c.mission ? (
            <dl className="vm">
              {c.vision ? <div><dt><Svg d={EYE} />{hi ? "दृष्टि" : "Vision"}</dt><dd>{tr(c.vision, env.lang)}</dd></div> : null}
              {c.mission ? <div><dt><Svg d={TARGET} />{hi ? "ध्येय" : "Mission"}</dt><dd>{tr(c.mission, env.lang)}</dd></div> : null}
            </dl>
          ) : null}
          {c.leadership.length > 0 ? (
            <ul className="lead" aria-label={hi ? "नेतृत्व" : "Leadership"}>
              {c.leadership.map((l, i) => <li key={i}><span className="dot" aria-hidden>{initial(l.name)}</span><span><b>{l.name}</b><small>{tr(l.role, env.lang)}{l.bio ? `, ${tr(l.bio, env.lang)}` : ""}</small></span></li>)}
            </ul>
          ) : null}
        </div>
      </div></section>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------- academics
export function AcademicsStudio({ c, design, env }: { c: BlockContent<"academics">; design: StudioDesign; env: BlockEnv }) {
  const hi = env.lang === "hi";
  const idx = Math.max(0, c.stages.findIndex((s) => s.id === env.query.stage));
  const active = c.stages[idx]!;
  return (
    <div className="dq-acad" {...attrs(design)}>
      <section className="ac" id="academics" aria-labelledby="acad-h"><div className="in">
        <div className="head"><p className="kick">{hi ? "शैक्षणिक" : "Academics"}</p>
          <h2 id="acad-h">{hi ? <>हर चरण के साथ <em>बढ़ती सीख</em></> : <>Learning that grows <em>with every stage</em></>}</h2>
          <p className="sub">{hi ? "अपने बच्चे की उम्र के अनुसार सीखने का तरीका देखने के लिए चरण चुनें।" : "Choose a stage to see how learning is shaped for your child's age."}</p></div>
        <Pick env={env} name="stage" hash="academics" className="tabs" role="tablist" label="Stages">
          {c.stages.map((s, i) => (
            <button key={s.id} type="submit" name="stage" value={s.id} role="tab" aria-selected={i === idx} data-tone={STAGE_TONES[i % STAGE_TONES.length]}><span className="n">{String(i + 1).padStart(2, "0")}</span><span className="t">{tr(s.label, env.lang)}</span>{s.grades ? <span className="a">{s.grades}</span> : null}</button>
          ))}
        </Pick>
        <div className="body"><div className="panel" role="tabpanel" data-tone={STAGE_TONES[idx % STAGE_TONES.length]}>
          {active.grades ? <span className="cls">{active.grades}</span> : null}
          <h3>{tr(active.label, env.lang)}</h3>
          {active.summary ? <p>{tr(active.summary, env.lang)}</p> : null}
          {active.subjects.length ? <ul className="subj">{active.subjects.map((s, i) => <li key={i}><i />{tr(s, env.lang)}</li>)}</ul> : null}
        </div>
          {c.highlights.length > 0 ? <ul className="nep">{c.highlights.map((h, i) => <li key={i}><span className="ico"><Svg d={CHECK} /></span><div><b>{tr(h, env.lang)}</b></div></li>)}</ul> : null}
        </div>
      </div></section>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------- notice board
const NEW_DAYS = 7, DAY = 86_400_000;
const MONTH = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const MONTH_FULL = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const MONTH_HI = ["जन", "फ़र", "मार्च", "अप्रै", "मई", "जून", "जुला", "अग", "सित", "अक्टू", "नव", "दिस"];
const MONTH_FULL_HI = ["जनवरी", "फ़रवरी", "मार्च", "अप्रैल", "मई", "जून", "जुलाई", "अगस्त", "सितंबर", "अक्टूबर", "नवंबर", "दिसंबर"];
/** The usual notice categories, in Hindi. A school's own category name is shown as written. */
const CATEGORY_HI: Record<string, string> = {
  admissions: "प्रवेश", admission: "प्रवेश", exams: "परीक्षा", exam: "परीक्षा", examinations: "परीक्षा", holidays: "अवकाश", holiday: "अवकाश",
  events: "कार्यक्रम", event: "कार्यक्रम", fees: "शुल्क", fee: "शुल्क", general: "सामान्य", sports: "खेलकूद", results: "परिणाम", circulars: "परिपत्र",
  circular: "परिपत्र", transport: "परिवहन", meetings: "बैठक", ptm: "अभिभावक-शिक्षक बैठक", academics: "शैक्षणिक", activities: "गतिविधियाँ",
};
export const categoryLabel = (c: string, hi: boolean) => (hi ? CATEGORY_HI[c.trim().toLowerCase()] ?? c : c);
export function NoticeStudio({ c, design, env, now = new Date() }: { c: BlockContent<"notice_board">; design: StudioDesign; env: BlockEnv; now?: Date }) {
  const hi = env.lang === "hi";
  const cats = [...new Set(c.notices.map((n) => n.category))];
  const classes = [...new Set(c.notices.flatMap((n) => n.classes))];
  const cat = env.query.category, cls = env.query.class;
  const shown = c.notices
    .filter((n) => (!cat || n.category.toLowerCase() === cat.toLowerCase()) && (!cls || n.classes.length === 0 || n.classes.includes(cls)))
    .sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.date.localeCompare(a.date));
  const isNew = (d: string) => { const age = now.getTime() - Date.parse(`${d}T00:00:00Z`); return age >= -DAY && age <= NEW_DAYS * DAY; };
  const monthOf = (date: string) => { const d = new Date(`${date}T00:00:00Z`); return `${(hi ? MONTH_FULL_HI : MONTH_FULL)[d.getUTCMonth()]} ${d.getUTCFullYear()}`; };
  const rows = shown.flatMap((n, k) => {
    const d = new Date(`${n.date}T00:00:00Z`);
    const ym = monthOf(n.date);
    const out = [];
    if (k === 0 || ym !== monthOf(shown[k - 1]!.date)) out.push(<li key={`m${n.id}`} className="mh" aria-hidden>{ym}</li>);
    out.push(
      <li key={n.id} className={n.pinned ? "nt pin" : "nt"} data-tone={categoryTone(n.category)}>
        <div className="d"><b>{String(d.getUTCDate()).padStart(2, "0")}</b><small>{(hi ? MONTH_HI : MONTH)[d.getUTCMonth()]}</small></div>
        <div className="c"><div className="m"><div className="tg">
          {n.pinned ? <span className="tag pn">{hi ? "प्रमुख" : "Pinned"}</span> : null}
          {isNew(n.date) ? <span className="tag nw">{hi ? "नया" : "NEW"}</span> : null}
          <span className="tag" data-c={n.category} data-tone={categoryTone(n.category)}>{categoryLabel(n.category, hi)}</span>
          {n.classes.length ? <span className="tag cl">{hi ? "कक्षा" : "Class"} {n.classes.join(", ")}</span> : null}
        </div><span className="tt">{tr(n.title, env.lang)}</span></div>
          {n.url ? <a className="pdf" href={safeHref(n.url)} rel="noopener">PDF</a> : null}</div>
      </li>,
    );
    return out;
  });
  const chip = (name: string, label: string, value: string, on: boolean, tone?: string) => <button key={label} type="submit" name={name} value={value} className="chip" aria-pressed={on} data-tone={tone}>{label}</button>;
  return (
    <div className="dq-notice" {...attrs(design)}>
      <section className="nb" id="notices" aria-labelledby="notice-h"><div className="in">
        <div className="head"><p className="kick">{hi ? "सूचना पट्ट" : "Notice Board"}</p>
          <h2 id="notice-h">{hi ? <>सूचनाएँ और <em>परिपत्र</em></> : <>Notices &amp; <em>circulars</em></>}</h2>
          <p className="sub">{hi ? "विद्यालय कार्यालय की ताज़ा सूचनाएँ। श्रेणी या कक्षा से छाँटें।" : "Latest updates from the school office. Filter by category or class."}</p></div>
        <div className="filt" role="group" aria-label={hi ? "छाँटें" : "Filters"}>
          <h4>{hi ? "श्रेणी" : "Category"}</h4>
          <Pick env={env} name="category" hash="notices" className="grp">
            {chip("category", hi ? "सभी" : "All", "", !cat)}{cats.map((x) => chip("category", categoryLabel(x, hi), x, cat?.toLowerCase() === x.toLowerCase(), categoryTone(x)))}
          </Pick>
          {classes.length > 0 ? <><h4>{hi ? "कक्षा" : "Class"}</h4>
            <Pick env={env} name="class" hash="notices" className="grp">
              {chip("class", hi ? "सभी कक्षाएँ" : "All classes", "", !cls)}{classes.map((x) => chip("class", x, x, cls === x))}
            </Pick></> : null}
        </div>
        <div className="lw"><div className="thead"><span>{hi ? "तिथि" : "Date"}</span><span>{hi ? "सूचना" : "Notice"}</span><span>{hi ? "फ़ाइल" : "File"}</span></div>
          <ul className="list" aria-live="polite">{rows.length ? rows : <li className="empty">{hi ? "इन फ़िल्टर से कोई सूचना नहीं मिली।" : "No notices match these filters."}</li>}</ul></div>
      </div></section>
    </div>
  );
}

// ------------------------------------------------------------------------------- admissions and enquiry form
export function AdmissionsFormStudio({ c, design, env }: { c: BlockContent<"admissions">; design: StudioDesign; env: BlockEnv }) {
  const hi = env.lang === "hi";
  const t = (v: Parameters<typeof tr>[0]) => tr(v, env.lang);
  const tabs = [
    ...(c.ageCriteria.length ? [{ id: "age", label: hi ? "आयु मानदंड" : "Age criteria" }] : []),
    ...(c.feeOverview.length ? [{ id: "fee", label: hi ? "शुल्क" : "Fees" }] : []),
    ...(c.steps.length ? [{ id: "steps", label: hi ? "आवेदन कैसे करें" : "How to apply" }] : []),
  ];
  return (
    <div className="dq-admf" {...attrs(design)}>
      <section className="adm" id="admissions" aria-labelledby="adm-h"><div className="in">
        <div className="head"><p className="kick">{hi ? "प्रवेश" : "Admissions"}</p>
          <h2 id="adm-h">{hi ? <>{env.tenantName} में <em>प्रवेश</em></> : <>Admissions at <em>{env.tenantName}</em></>}</h2>
          <p className="sub">{t(c.eligibility)}</p></div>
        {tabs.length ? (
          <div className="info" data-tab={tabs[0]!.id}>
            {tabs.length > 1 ? <TabBar tabs={tabs} /> : null}
            {c.ageCriteria.length ? <div className="card age"><h3>{hi ? "आयु मानदंड" : "Age criteria"}</h3><dl>{c.ageCriteria.map((a) => <div className="row" key={a.grade}><dt className="k">{a.grade}</dt><dd className="v">{tr(a.minAge, env.lang)}</dd></div>)}</dl></div> : null}
            {c.feeOverview.length ? <div className="card fee"><h3>{hi ? "शुल्क विवरण" : "Fee overview"}</h3><dl>{c.feeOverview.map((a) => <div className="row" key={a.grade}><dt className="k">{a.grade}</dt><dd className="v">{tr(a.fee, env.lang)}</dd>{env.canEnquire || env.demo ? <a className="en" href="#enquire-form">{hi ? "पूछताछ" : "Enquire"}</a> : null}</div>)}</dl></div> : null}
            {c.steps.length ? <div className="card steps"><h3>{hi ? "आवेदन कैसे करें" : "How to apply"}</h3><ol>{c.steps.map((s, i) => <li key={i}>{t(s)}</li>)}</ol></div> : null}
          </div>
        ) : null}
        {env.canEnquire || env.demo ? <div className="card form" id="enquire-form"><EnquiryForm env={env} classes={c.classesOpen} variant="admf" /></div> : null}
      </div></section>
    </div>
  );
}

// ------------------------------------------------------------------------------------------------- faculty
const initials = (n: string) => n.replace(/^(Mr|Ms|Mrs|Dr)\.?\s+/i, "").split(" ").filter(Boolean).map((x) => x[0]).slice(0, 2).join("");
/** A score such as "98.2%" drawn as a bar between 50% and 100%, in steps of 5 (the CSS has one class per step). */
const barClass = (score: string) => { const v = parseFloat(score); if (!Number.isFinite(v) || v > 100 || v < 0) return ""; return ` pp${Math.round(Math.max(0, Math.min(100, (v - 50) * 2)) / 5) * 5}`; };
export function FacultyStudio({ c, design, env }: { c: BlockContent<"faculty">; design: StudioDesign; env: BlockEnv }) {
  const hi = env.lang === "hi";
  const tabs = [
    ...(c.toppers.length ? [{ id: "top", label: hi ? "बोर्ड टॉपर्स" : "Board toppers" }] : []),
    ...(c.members.length ? [{ id: "fac", label: hi ? "शिक्षक" : "Faculty" }] : []),
    ...(c.achievements.length ? [{ id: "ach", label: hi ? "उपलब्धियाँ" : "Achievements" }] : []),
    ...(c.testimonials.length ? [{ id: "tst", label: hi ? "अभिभावक कहते हैं" : "Parents say" }] : []),
  ];
  if (!tabs.length) return null;
  return (
    <div className="dq-facu" {...attrs(design)}>
      <section className="fa" id="faculty" aria-labelledby="fac-h"><div className="in" data-tab={tabs[0]!.id}>
        <div className="head"><p className="kick">{hi ? "शिक्षक और उपलब्धियाँ" : "Faculty & Achievements"}</p>
          <h2 id="fac-h">{hi ? <>हमारे विद्यालय के पीछे के <em>लोग और परिणाम</em></> : <>The people and results <em>behind our school</em></>}</h2>
          <p className="sub">{hi ? "टॉपर्स, शिक्षक और वे क्षण जिन पर हमें गर्व है।" : "Toppers, teachers and moments we are proud of."}</p></div>
        {tabs.length > 1 ? <TabBar tabs={tabs} /> : null}
        {c.toppers.length ? <div className="top" id="toppers"><h3>{hi ? "बोर्ड टॉपर्स" : "Board Toppers"}</h3><ul>{c.toppers.map((x, i) => (
          <li key={i} className={`c${barClass(x.score)}`}><p className="pc">{x.score}</p><p className="nm">{x.name}</p><p className="cl">{tr(x.exam, env.lang)} · {x.year}{x.note ? ` · ${tr(x.note, env.lang)}` : ""}</p></li>))}</ul></div> : null}
        {c.members.length ? <div className="fac"><h3>{hi ? "शिक्षक" : "Faculty"}</h3><ul aria-label={hi ? "शिक्षक" : "Faculty"}>{c.members.map((m, i) => (
          <li key={i} className="c"><span className="av" aria-hidden>{initials(m.name)}</span><div><p className="nm">{m.name}</p><p className="rl">{tr(m.role, env.lang)}{m.subject ? ` · ${tr(m.subject, env.lang)}` : ""}</p>{m.qualification ? <p className="ql">{m.qualification}</p> : null}</div></li>))}</ul></div> : null}
        {c.achievements.length ? <div className="ach"><h3>{hi ? "उपलब्धियाँ" : "Achievements"}</h3><ul>{c.achievements.map((a, i) => <li key={i}><span className="yr">{a.year}</span><span>{tr(a.title, env.lang)}</span></li>)}</ul></div> : null}
        {c.testimonials.length ? <div className="tst" id="testimonials"><h3>{hi ? "अभिभावकों के विचार" : "What parents say"}</h3><ul>{c.testimonials.map((x, i) => (
          <li key={i} className="c"><Svg d={QUOTE} className="qm" /><blockquote><p>“{tr(x.quote, env.lang)}”</p></blockquote><footer>{tr(x.name, env.lang)}{x.relation ? `, ${tr(x.relation, env.lang)}` : ""}</footer></li>))}</ul></div> : null}
      </div></section>
    </div>
  );
}

// ------------------------------------------------------------------------------------------------- gallery
const RATIOS = 4;
export function GalleryStudio({ c, design, env }: { c: BlockContent<"gallery">; design: StudioDesign; env: BlockEnv }) {
  const hi = env.lang === "hi";
  const library = selectGalleryItems(env.media, env.tenantId).map(({ m, url }) => ({ id: m.id, url, alt: m.altText, caption: m.caption ?? undefined, album: m.album?.trim() || undefined }));
  const picked = c.photos.flatMap((p, i) => { const url = siteImageUrl(env.tenantId, p.key); return url ? [{ id: `p${i}`, url, alt: p.alt, caption: p.caption ? tr(p.caption, env.lang) : undefined, album: undefined as string | undefined }] : []; });
  const all = [...picked, ...library];
  if (all.slice(0, 16).length < 3) return null;
  // Category chips (the owner's file) are the school's own photo albums; shown only when it has two or more, and only in
  // the layouts the file filters in (strip, featured, band and carousel always show everything).
  const albums = [...new Set(library.flatMap((p) => (p.album ? [p.album] : [])))].slice(0, 8);
  const filters = albums.length >= 2 && ![0, 3, 4, 9].includes(design.layout);
  const album = filters && env.query.album && albums.includes(env.query.album) ? env.query.album : undefined;
  const shown = album ? all.filter((p) => p.album === album) : all;
  const photos = (shown.length ? shown : all).slice(0, 16);
  const rail = design.layout === 0 || design.layout === 4;
  const tile = (p: (typeof photos)[number], i: number, hidden: boolean, key: string) => (
    <li key={key} className={`a${i % RATIOS}`} aria-hidden={hidden || undefined}>
      <button type="button" className={`tile v${i % 4}`} data-i={i} tabIndex={hidden ? -1 : undefined} aria-label={`${hi ? "फ़ोटो देखें" : "View photo"}: ${p.caption || p.alt}`}>
        <span className="ph"><Image src={p.url} alt={hidden ? "" : p.alt} fill sizes="(min-width:1024px) 360px, 70vw" loading="lazy" /><span className="num">{String(i + 1).padStart(2, "0")}</span></span>
        {p.caption ? <span className="cap">{p.caption}</span> : null}
      </button>
    </li>
  );
  const first = photos.map((p, i) => tile(p, i, false, `a${i}`));
  return (
    <div className="dq-gal" {...attrs(design)}>
      <section className="gl" id="gallery" aria-labelledby="gal-h"><div className="in">
        <div className="top"><div><p className="kick">{hi ? "हमारा परिसर" : "Our campus"}</p>
          <h2 id="gal-h">{tr(c.heading, env.lang) || (hi ? <>विद्यालय <em>जीवन</em></> : <>Life at <em>school</em></>)}</h2>
          <p className="sub">{hi ? "त्योहार, कक्षाएँ, मैच और रोज़मर्रा के पल।" : "Festivals, classrooms, matches and everyday moments."}</p></div>
          <label className="sw"><input type="checkbox" role="switch" aria-label={hi ? "तस्वीरों की पट्टी रोकें" : "Pause the photo strip"} /><span>{hi ? "पट्टी रोकें" : "Pause strip"}</span></label>
        </div>
        {filters ? <Pick env={env} name="album" hash="gallery" className="chips" role="group" label={hi ? "फ़ोटो छाँटें" : "Filter photos"}>
          <button type="submit" name="album" value="" className="chip" aria-pressed={!album}>{hi ? "सभी" : "All"}</button>
          {albums.map((a) => <button key={a} type="submit" name="album" value={a} className="chip" aria-pressed={album === a} data-tone={categoryTone(a)}>{a}</button>)}
        </Pick> : null}
        <div className="stage">
          <ul className="rail">{first}{rail ? photos.map((p, i) => tile(p, i, true, `b${i}`)) : null}</ul>
          {rail ? <ul className="rail rv r2" aria-hidden>{[...photos.keys()].reverse().flatMap((i) => [tile(photos[i]!, i, true, `r${i}`), tile(photos[i]!, i, true, `s${i}`)])}</ul> : null}
        </div>
      </div></section>
      <Lightbox label={hi ? "फ़ोटो दर्शक" : "Photo viewer"} prev={hi ? "पिछली फ़ोटो" : "Previous photo"} next={hi ? "अगली फ़ोटो" : "Next photo"} close={hi ? "बंद करें" : "Close"} />
    </div>
  );
}

// ------------------------------------------------------------------------------------------------- top bar
export function TopbarStudio({ c, design, env }: { c: BlockContent<"header">; design: StudioDesign; env: BlockEnv }) {
  const hi = env.lang === "hi";
  const t = (v: Parameters<typeof tr>[0]) => tr(v, env.lang);
  const wa = whatsappLink(c.whatsappNumber ?? env.whatsappNumber, `Hello ${env.tenantName}, I have a query.`);
  const tel = c.phone ? `tel:${c.phone.replace(/[^\d+]/g, "")}` : undefined;
  const ticker = [...(c.admissionTicker ? [c.admissionTicker] : []), ...c.announcements];
  const other = hi ? "en" : "hi";
  // The first notice is marked as showing from the start, so the fade, slide and arrow tickers are never blank before (or without) their script.
  const item = (x: (typeof ticker)[number], i: number, copy: boolean) => <li key={`${copy ? "c" : ""}${i}`} className={!copy && i === 0 && (design.ticker ?? 1) > 1 ? "on" : undefined} aria-hidden={copy || undefined}><span>{t(x)}</span></li>;
  return (
    <div className="dq-topbar" {...attrs(design)} data-a={String((design.ticker ?? 1) - 1)} data-e={String((design.effect ?? 1) - 1)}>
      <div className="tb" role="region" aria-label={hi ? "विद्यालय की सूचनाएँ और त्वरित लिंक" : "School announcements and quick links"}><div className="tb-in">
        <div className="tkw">
          {ticker.length ? <><span className="bdg">{hi ? "ताज़ा" : "Latest"}</span>
            <button type="button" className="tp" aria-label={hi ? "पिछली सूचना" : "Previous notice"}>‹</button>
            <div className="tk"><ul className="trk">{ticker.map((x, i) => item(x, i, false))}{(design.ticker ?? 1) === 1 ? ticker.map((x, i) => item(x, i, true)) : null}</ul></div>
            <button type="button" className="tn" aria-label={hi ? "अगली सूचना" : "Next notice"}>›</button>
            {(design.ticker ?? 1) > 1 ? <TopbarTicker mode={(design.ticker ?? 1) - 1} /> : null}</> : null}
        </div>
        <div className="ct"><div className="ca">
          {tel && c.phone ? <a className="ph" href={tel}>{c.phone}</a> : null}
          {wa ? <a className="wa" href={wa} rel="noopener">{hi ? "व्हाट्सऐप" : "WhatsApp"}</a> : null}
          <a className="md" href={siteHref(env, "/mandatory-public-disclosure")}>{hi ? "सीबीएसई अनिवार्य प्रकटीकरण" : "CBSE Mandatory Disclosure"}</a>
        </div><div className="cb">
          {c.bilingual ? <a className="lg" hrefLang={other} href={qs(env, { lang: other === "hi" ? "hi" : undefined })} aria-label={other === "hi" ? "हिन्दी में देखें" : "View in English"}>{other === "hi" ? "हिन्दी" : "English"}</a> : null}
          <a className="pt" href={schoolLoginHref(env, SITE_URL)}>{hi ? "स्कूल पोर्टल लॉगिन" : "School Portal Login"}</a>
          {ticker.length ? <label className="pz" aria-label={hi ? "सूचनाएँ रोकें" : "Pause announcements"}><input id="tb-pause" type="checkbox" role="switch" />❚❚</label> : null}
        </div></div>
      </div></div>
    </div>
  );
}
