import type { Metadata } from "next";
import Link from "@/components/marketing/MLink";
import { ArrowRight, BookOpen, CheckCircle2, Languages, Megaphone, Newspaper, ShieldCheck, Sparkles } from "lucide-react";
import { moduleBySlug } from "@/lib/marketing/catalog";
import { MAGAZINE_MOODS, MAGAZINE_STYLES, magazineStyle } from "@/lib/magazine/styles";
import { buildMarketingMetadata } from "@/lib/seo/metadata";
import { buildBreadcrumbListSchema, buildFaqPageSchema } from "@/lib/seo/schema";
import { JsonLdScript } from "@/components/seo/JsonLdScript";
import { Breadcrumbs, FaqList, Section, WalkthroughCta } from "@/components/marketing/PageParts";
import { Band, FlowSteps, IconCards } from "@/components/marketing/EditorialBlocks";
import { MagazineCover } from "@/components/marketing/MagazineCover";

const SLUG = "school-magazine-studio";
const PATH = `/platform/${SLUG}`;
/** The page stylesheet (covers and layout). Bump the version when public/magazine/magazine.css changes; it is cached for a year. */
const MAGAZINE_CSS = "/magazine/magazine.css?v=2";

export const metadata: Metadata = buildMarketingMetadata({
  path: PATH,
  title: "School Magazine & Social Media Studio",
  description: "A professionally designed school magazine and termly newsletters in 56 styles, plus your school's LinkedIn, Facebook, Instagram, YouTube and Google pages handled with care. An optional DronaIQ add-on.",
  image: "platform",
});

const MOOD_NOTE: Record<string, string> = {
  Classic: "Navy, maroon and gold. The look of a school with a long story.",
  Premium: "Ivory, emerald and gold leaf. For international and senior schools.",
  Bold: "Confident colour for sports issues, toppers and annual days.",
  Soft: "Gentle pastels for junior wings and early years.",
  Nature: "Leaf, earth and water tones for eco clubs and green campuses.",
  Playful: "Bright and cheerful for pre-primary newsletters.",
  Dark: "Night-sky covers for special and alumni editions.",
};

const FAQS = [
  { q: "Is this included in our DronaIQ plan?", a: "No. School Magazine & Social Media Studio is an optional add-on, priced separately from your DronaIQ plan. The price depends on how many magazine issues and newsletters you want each year and which social pages we handle. You get a written quote before any work begins." },
  { q: "Who owns our social media pages?", a: "Your school does, always. Pages are created in the school's name with the school as owner and admin. DronaIQ is added as an editor, and you can remove that access at any time." },
  { q: "Will anything be posted without our approval?", a: "No. Every magazine issue, newsletter and social post is sent to the principal (or a person you choose) for approval first. Nothing goes out until it is approved." },
  { q: "How do you handle photos of students?", a: "We use only photos marked in DronaIQ with verified parental consent, in line with the DPDP Act. Photos without consent are never used, and families can withdraw consent at any time." },
  { q: "Can the magazine be in Hindi, or in both languages?", a: "Yes. Several styles use Devanagari-ready fonts, and issues can be in Hindi, English or both." },
  { q: "Do you print the magazine?", a: "We deliver a print-ready A4 PDF that any local press can print, plus a web edition on your school website and a light PDF for WhatsApp. If you want, we can recommend print partners near you." },
];

export default function MagazineStudioPage() {
  const m = moduleBySlug(SLUG);
  const hero = ["royal-navy-and-orange", "ivory-and-emerald", "lotus-pond"].map((id) => magazineStyle(id)!).filter(Boolean);
  const schemas = [
    buildBreadcrumbListSchema([{ name: "Home", path: "/" }, { name: "Platform", path: "/platform" }, { name: "School Magazine & Social Media Studio", path: PATH }]),
    buildFaqPageSchema(PATH, FAQS),
  ];
  return (
    <>
      <link rel="stylesheet" href={MAGAZINE_CSS} precedence="magazine" />
      <JsonLdScript data={schemas} />

      {/* ── Hero ── */}
      <section className="mz-hero" aria-labelledby="mz-h">
        <div className="mz-hero-inner">
          <div>
            <Breadcrumbs trail={[{ label: "Platform", href: "/platform" }, { label: "School Magazine & Social Media Studio" }]} />
            <p className="mz-addon"><Sparkles aria-hidden />Optional add-on, priced separately</p>
            <h1 id="mz-h" className="mz-h1">Your school&apos;s year, <span>beautifully published.</span></h1>
            <p className="mz-lede">A professionally designed annual magazine and termly newsletters, plus your school&apos;s LinkedIn, Facebook, Instagram, YouTube and Google pages run with care. Teachers share the moments; we turn them into something families keep.</p>
            <div className="mz-ctas">
              <Link href="/company/contact" className="dq-btn-saffron dq-sheen inline-flex items-center gap-2 rounded-lg px-6 py-3">Get a quote<ArrowRight className="h-4 w-4" /></Link>
              <a href="#styles" className="mz-ghost">See the 56 styles</a>
            </div>
            <ul className="mz-hero-facts">
              <li><b>56</b><span>magazine styles</span></li>
              <li><b>6</b><span>social platforms</span></li>
              <li><b>Every post</b><span>approved by you</span></li>
            </ul>
          </div>
          <div className="mz-stack" aria-label="Sample magazine covers">
            {hero[1] && <MagazineCover look={hero[1]} className="mz-stack-back" masthead="The Chronicle" issue="Alumni Edition" headline="Fifty years of friendships" chip="Alumni" photo={{ src: "/photos/school/dance-function.webp", alt: "" }} />}
            {hero[2] && <MagazineCover look={hero[2]} className="mz-stack-mid" masthead="Little Lotus" issue="Term Newsletter" headline="Our first science fair" chip="Junior wing" photo={{ src: "/photos/school/science-fair.webp", alt: "" }} />}
            {hero[0] && <MagazineCover look={hero[0]} className="mz-stack-front" masthead="The Chronicle" headline="Where curiosity becomes character" chip="Annual Day special" photo={{ src: "/photos/school/students-campus.webp", alt: "" }} priority />}
          </div>
        </div>
      </section>

      {/* ── Two services ── */}
      <Band tone="white" eyebrow="What you get" title="Two services, one story" intro="Everything your school does in a year, told well and seen in the right places.">
        <div className="mz-duo">
          <article className="mz-duo-card">
            <span className="mz-duo-icon"><Newspaper aria-hidden /></span>
            <h3>School magazine and newsletters</h3>
            <ul>
              <li><CheckCircle2 aria-hidden />An annual magazine: principal&apos;s message, toppers, events, houses, sports, alumni and student writing</li>
              <li><CheckCircle2 aria-hidden />Termly newsletters that reach every family as a PDF and on WhatsApp</li>
              <li><CheckCircle2 aria-hidden />Print-ready A4 files, a web edition on your school site, and a light PDF for phones</li>
              <li><CheckCircle2 aria-hidden />56 professional styles, each checked for readability, with Hindi-ready options</li>
            </ul>
          </article>
          <article className="mz-duo-card">
            <span className="mz-duo-icon"><Megaphone aria-hidden /></span>
            <h3>Social media pages, handled</h3>
            <ul>
              <li><CheckCircle2 aria-hidden />LinkedIn, Facebook, Instagram, YouTube, X and Google Business Profile, set up or tidied up in your school&apos;s name</li>
              <li><CheckCircle2 aria-hidden />A planned monthly calendar: events, achievements, teacher spotlights, admissions season</li>
              <li><CheckCircle2 aria-hidden />Posts designed in your school&apos;s colours, written in Hindi or English</li>
              <li><CheckCircle2 aria-hidden />A plain-language monthly report of what was published and how families responded</li>
            </ul>
          </article>
        </div>
      </Band>

      {/* ── 56 styles ── */}
      <section id="styles" className="mz-styles" aria-labelledby="mz-styles-h">
        <div className="mz-wrap">
          <p className="mz-eyebrow">The style library</p>
          <h2 id="mz-styles-h" className="mz-h2">56 styles, grouped by mood</h2>
          <p className="mz-intro">Each style is five colours and a font pair, chosen to look right in print and on a phone. Text colours are picked automatically so every page stays readable. Choose one for the year, or a different mood for each issue.</p>
          {MAGAZINE_MOODS.map((mood) => {
            const list = MAGAZINE_STYLES.filter((s) => s.mood === mood);
            if (!list.length) return null;
            return (
              <div key={mood} className="mz-mood">
                <div className="mz-mood-head"><h3>{mood}</h3><p>{MOOD_NOTE[mood]}</p><span>{list.length} styles</span></div>
                <ul className="mz-grid">
                  {list.map((s) => (
                    <li key={s.id} className={`mz-${s.id}`}>
                      <MagazineCover look={s} headline="Where curiosity becomes character" chip={mood === "Dark" ? "Special edition" : undefined} />
                      <p className="mz-name">{s.name}</p>
                      <p className="mz-meta">{s.font.heading} and {s.font.body}{s.font.hindi ? <span className="mz-hi"><Languages aria-hidden />Hindi</span> : null}</p>
                      <p className="mz-dots" aria-hidden><i className="d1" /><i className="d2" /><i className="d3" /><i className="d4" /><i className="d5" /></p>
                    </li>
                  ))}
                </ul>
              </div>
            );
          })}
        </div>
      </section>

      {/* ── Benefits ── */}
      <Band tone="ivory" eyebrow="Why it matters" title="What it does for your school" intro="A magazine and well-kept social pages are among the simplest ways a school earns trust, and keeps it.">
        <IconCards cols={3} items={[
          { icon: "HeartHandshake", title: "Pride at home", text: "Families see their children's year told with care. A printed magazine stays on the shelf for years, and gets shown to grandparents and relatives." },
          { icon: "UserPlus", title: "More admission enquiries", text: "Parents choosing a school look you up on Google, Instagram and Facebook first. Active pages full of real school life turn that search into a visit." },
          { icon: "Users", title: "A lasting alumni bond", text: "Alumni editions and a LinkedIn page keep former students close: as mentors, speakers, donors and, one day, parents." },
          { icon: "Briefcase", title: "Better teachers and partners", text: "A professional LinkedIn presence helps you hire good teachers and opens doors to universities, sponsors and community partners." },
          { icon: "FileCheck", title: "A record for inspections", text: "Every issue becomes an archive of events, results and activities, useful for board inspections, accreditation and annual reports." },
          { icon: "Trophy", title: "Every child seen", text: "Not just toppers: house captains, artists, athletes, debaters and volunteers all find a place in the story." },
        ]} />
      </Band>

      {/* ── Reach ── */}
      <section className="mz-reach" aria-labelledby="mz-reach-h">
        <div className="mz-wrap">
          <p className="mz-eyebrow">Reach</p>
          <h2 id="mz-reach-h" className="mz-h2">One story, seen in seven places</h2>
          <p className="mz-intro">Each piece is made once and shaped for wherever your families, alumni and future parents already spend their time.</p>
          <ol className="mz-channels">
            <li><b>Printed magazine</b><span>A keepsake copy in every home.</span></li>
            <li><b>WhatsApp</b><span>A light PDF that reaches every parent within minutes.</span></li>
            <li><b>School website</b><span>A web edition that also helps your school show up on Google.</span></li>
            <li><b>Google Business Profile</b><span>Fresh photos and updates where parents search “schools near me”.</span></li>
            <li><b>Instagram and Facebook</b><span>Daily school life for parents and the wider community.</span></li>
            <li><b>LinkedIn</b><span>Your school&apos;s professional face for teachers, alumni and partners.</span></li>
            <li><b>YouTube</b><span>Annual day, sports day and assemblies, kept and shared.</span></li>
          </ol>
        </div>
      </section>

      {/* ── Recommendation ── */}
      <Band tone="white" eyebrow="Our recommendation" title="What the best schools in the world do" intro="Leading schools in India and abroad treat their story as part of their education, not an afterthought. Here is the rhythm we recommend.">
        <div className="mz-rec">
          <ol className="mz-rec-list">
            <li><b>One annual magazine, made with care.</b> A real publication with an editorial voice, student writing and a cover worth keeping, not a photo dump.</li>
            <li><b>A newsletter every term.</b> Short and regular beats long and rare. Families stay connected between parent–teacher meetings.</li>
            <li><b>A LinkedIn page that looks like an institution.</b> Faculty achievements, results, partnerships and alumni news, posted steadily.</li>
            <li><b>Instagram and YouTube for life on campus.</b> Events, clubs and sport, shown honestly and with consent.</li>
            <li><b>One visual identity everywhere.</b> The same colours, fonts and tone on the magazine, website and every social page.</li>
          </ol>
          <aside className="mz-rec-card">
            <BookOpen aria-hidden />
            <h3>Where we suggest you start</h3>
            <p>An annual magazine, two termly newsletters, and active Google, Instagram and LinkedIn pages. Add Facebook, YouTube and X as your calendar grows.</p>
            <p className="mz-rec-note"><ShieldCheck aria-hidden />Consent-first and principal-approved, every time.</p>
          </aside>
        </div>
      </Band>

      {/* ── How it works ── */}
      <Band tone="ivory" eyebrow="How it works" title="From classroom moment to published page">
        <FlowSteps steps={(m?.workflow ?? []).map((text, i) => ({ icon: ["Palette", "ClipboardList", "Sparkles", "CheckCircle2", "Rocket"][i] ?? "Sparkles", title: `Step ${i + 1}`, text }))} />
      </Band>

      {/* ── Pricing note ── */}
      <section className="mz-price" aria-labelledby="mz-price-h">
        <div className="mz-wrap mz-price-inner">
          <div>
            <p className="mz-eyebrow">Pricing</p>
            <h2 id="mz-price-h" className="mz-h2">Priced separately, quoted for your school</h2>
            <p className="mz-intro">This add-on is billed separately from your DronaIQ plan. Your quote depends on the number of magazine issues and newsletters each year, the social pages you want handled, and print support. You see the full price in writing before any work starts.</p>
          </div>
          <Link href="/company/contact" className="dq-btn-saffron dq-sheen inline-flex items-center gap-2 rounded-lg px-6 py-3">Ask for a quote<ArrowRight className="h-4 w-4" /></Link>
        </div>
      </section>

      <Section eyebrow="FAQs" title="Questions schools ask">
        <FaqList faqs={FAQS} />
      </Section>
      <WalkthroughCta heading="See your school's magazine before you decide" />
    </>
  );
}
