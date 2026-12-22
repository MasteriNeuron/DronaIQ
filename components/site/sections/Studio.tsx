import { tr, type BlockContent } from "@/lib/site/blocks";
import type { StudioDesign } from "@/lib/site/sections/catalog";
import { safeHref } from "@/lib/security/safeHref";
import { SITE_URL } from "@/lib/marketing/site";
import { siteHref, type BlockEnv, schoolLoginHref } from "../types";
import { EnquiryForm } from "../blocks/EnquiryForm";

/**
 * Accreditations, news and alumni, contact and map, and the footer, from the owner's 60-design files
 * (design/owner/), in the school's palette and fonts. Only the school's own content is shown.
 */

const initials = (s: string) => s.replace(/[^A-Za-z0-9 ]/g, " ").split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join("") || "★";

export function AccreditationsStudio({ faculty, hero, design, env }: { faculty?: BlockContent<"faculty">; hero?: BlockContent<"hero">; design: StudioDesign; env: BlockEnv }) {
  const hi = env.lang === "hi";
  const aff = hero?.stats.find((s) => /affiliation/i.test(tr(s.label, "en")));
  const items = [
    ...(aff ? [{ title: tr(aff.label, env.lang), detail: aff.value }] : []),
    ...(faculty?.achievements ?? []).map((a) => ({ title: tr(a.title, env.lang), detail: a.year })),
  ];
  if (items.length < 2) return null;
  const card = (a: (typeof items)[number], i: number, copy = false) => (
    <li key={`${copy ? "c" : ""}${i}`} className={copy ? "copy" : undefined} aria-hidden={copy || undefined}><i>{initials(a.title)}</i><b>{a.title}</b><small>{a.detail}</small></li>
  );
  return (
    <section id="recognition" className="dq-accr" data-l={design.layout + 1} data-f={design.finish} aria-labelledby="accr-h">
      <div className="mx"><h2 id="accr-h">{hi ? "हमारी मान्यताएँ और उपलब्धियाँ" : "Recognition we are proud of"}</h2>
        <ul>{items.map((a, i) => card(a, i))}{items.map((a, i) => card(a, i, true))}</ul></div>
    </section>
  );
}

export function NewsStudio({ notices, faculty, design, env }: { notices?: BlockContent<"notice_board">; faculty?: BlockContent<"faculty">; design: StudioDesign; env: BlockEnv }) {
  const hi = env.lang === "hi";
  const news = (notices?.notices ?? []).slice().sort((a, b) => b.date.localeCompare(a.date)).slice(0, 4);
  const alumni = (faculty?.alumni ?? []).slice(0, 4);
  if (news.length + alumni.length < 2) return null;
  const date = (d: string) => /^\d{4}-\d{2}-\d{2}$/.test(d) ? new Date(`${d}T00:00:00Z`).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "UTC" }) : d;
  return (
    <section id="news" className="dq-news" data-l={design.layout + 1} data-f={design.finish} aria-label={hi ? "समाचार और पूर्व छात्र" : "News and alumni"}>
      <div className="mx"><div className="w">
        {news.length ? <div className="set news"><h2>{hi ? "विद्यालय समाचार" : "School news"}</h2>{news.map((n, i) => (
          <article key={i}><time dateTime={n.date}>{date(n.date)}</time><h3>{tr(n.title, env.lang)}</h3>{n.category ? <p>{n.category}</p> : null}</article>
        ))}</div> : null}
        {alumni.length ? <div className="set al"><h2>{hi ? "हमारे पूर्व छात्र" : "Our alumni"}</h2>{alumni.map((a, i) => (
          <article key={i}><div className="av" aria-hidden /><span className="yr">{a.batch}</span><h3>{a.name}</h3><p>{tr(a.text, env.lang)}</p></article>
        ))}</div> : null}
      </div></div>
    </section>
  );
}

/** The map frame's address: Google's keyless embed for the school's name and address. Only this path is framable. */
export const mapEmbedUrl = (school: string, address: string) => `https://www.google.com/maps?q=${encodeURIComponent(`${school}, ${address}`)}&output=embed`;

export function ContactStudio({ footer, admissions, design, env }: { footer?: BlockContent<"footer">; admissions?: BlockContent<"admissions">; design: StudioDesign; env: BlockEnv }) {
  const c = footer?.contact, hi = env.lang === "hi";
  if (!c?.address) return null;
  const map = c.mapUrl ? safeHref(c.mapUrl) : `https://maps.google.com/?q=${encodeURIComponent(`${env.tenantName}, ${c.address}`)}`;
  return (
    <section id="enquire" className="dq-contact" data-l={design.layout + 1} data-f={design.finish} aria-labelledby="contact-h">
      <div className="mx"><h2 id="contact-h">{hi ? "हमसे मिलें या पूछताछ भेजें" : "Visit us or send an enquiry"}</h2>
        <div className="w">
          <address className="info"><h3>{hi ? "विद्यालय कार्यालय" : "School office"}</h3><p>{env.tenantName}<br />{c.address}</p>
            <p>{c.phone ? <>{hi ? "फ़ोन" : "Phone"}: <a href={`tel:${c.phone.replace(/[^\d+]/g, "")}`}>{c.phone}</a><br /></> : null}{c.email ? <>{hi ? "ईमेल" : "Email"}: <a href={`mailto:${c.email}`}>{c.email}</a></> : null}</p>
            {c.hours ? <p>{c.hours}</p> : null}</address>
          <EnquiryForm env={env} classes={admissions?.classesOpen ?? []} variant="studio" />
          {/* the embedded map is the only frame a school page allows besides payments (lib/security/csp.ts) */}
          <div className="map"><iframe src={mapEmbedUrl(env.tenantName, c.address)} title={hi ? `${env.tenantName} का नक्शा` : `Map of ${env.tenantName}`} loading="lazy" referrerPolicy="no-referrer-when-downgrade" sandbox="allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox" />
            <a className="pin" href={map} target="_blank" rel="noopener">{hi ? "नक्शे में खोलें" : "Open in Google Maps"}</a></div>
        </div></div>
    </section>
  );
}

export function FooterStudio({ footer, header, design, env }: { footer: BlockContent<"footer">; header?: BlockContent<"header">; design: StudioDesign; env: BlockEnv }) {
  const t = (v: Parameters<typeof tr>[0]) => tr(v, env.lang), hi = env.lang === "hi", c = footer.contact;
  const nav = (header?.nav ?? []).map((n) => ({ label: t(n.label), href: siteHref(env, safeHref(n.href)) }));
  const half = Math.ceil(nav.length / 2);
  return (
    <div className="dq-foot" data-l={design.layout + 1} data-f={design.finish}><div className="mx"><footer id="contact"><div className="in">
        <div className="news"><h2>{hi ? "प्रवेश खुले हैं" : "Admissions are open"}</h2><div className="frm"><a className="cta" href={siteHref(env, "/#enquire")}>{hi ? "पूछताछ करें" : "Send an enquiry"}</a></div></div>
        <div className="cols">
          <div className="brand"><h3>{env.tenantName}</h3><p>{c.address}{c.phone ? <><br />{c.phone}</> : null}{c.email ? <><br />{c.email}</> : null}</p></div>
          <nav aria-label={hi ? "मुख्य लिंक" : "Quick links"}><h3>{hi ? "मुख्य लिंक" : "Quick links"}</h3><ul>{nav.slice(0, half).map((n) => <li key={n.href}><a href={n.href}>{n.label}</a></li>)}</ul></nav>
          <nav aria-label={hi ? "विद्यालय" : "School"}><h3>{hi ? "विद्यालय" : "School"}</h3><ul>{nav.slice(half).map((n) => <li key={n.href}><a href={n.href}>{n.label}</a></li>)}</ul></nav>
          <nav aria-label={hi ? "अभिभावकों के लिए" : "For parents"}><h3>{hi ? "अभिभावकों के लिए" : "For parents"}</h3><ul>
            <li><a href={siteHref(env, "/mandatory-public-disclosure")}>{hi ? "अनिवार्य प्रकटीकरण" : "Mandatory disclosure"}</a></li>
            <li><a href={schoolLoginHref(env, SITE_URL)}>{hi ? "स्कूल पोर्टल" : "School portal login"}</a></li>
            {footer.legalLinks.map((l) => <li key={l.href}><a href={siteHref(env, safeHref(l.href))}>{t(l.label)}</a></li>)}
          </ul></nav>
        </div>
        {footer.social.length ? <div className="soc">{footer.social.map((s) => <a key={s.href} href={safeHref(s.href)} rel="noopener">{s.label}</a>)}</div> : null}
        <div className="legal"><span>© {new Date().getFullYear()} {env.tenantName}</span><a href="#main">{hi ? "ऊपर जाएँ" : "Back to top"}</a></div>
      </div></footer></div></div>
  );
}
