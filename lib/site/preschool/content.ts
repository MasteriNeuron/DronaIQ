/**
 * The content a pre-school design shows, read from the school's own site blocks. Sections the school has not filled in
 * are left out of the page rather than filled with sample claims; only the /demo sandbox shows the sample school.
 */
import { tr, type Lang, type RenderableBlock, type BlockContent, type BlockType } from "../blocks";
import { siteImageUrl } from "../mediaUrl";
import type { Values } from "./fill";

export interface PreschoolContent {
  name: string; city: string; subline: string; tagline: string;
  /** Short announcements for the scrolling strip, such as "Admissions open for 2027–28". */
  ticker: string[];
  kicker: string; headline: string; lead: string; cta: string; cta2: string;
  stats: { value: string; label: string }[];
  about: { title: string; text: string; text2: string; points: string[]; badge: string };
  programmes: { ages: string; name: string; text: string; points: string[] }[];
  why: { title: string; text: string }[];
  day: { time: string; title: string; text: string }[];
  notices: { day: string; mon: string; title: string; text: string; tag: string }[];
  facilities: { title: string; text: string }[];
  activities: { title: string; text: string }[];
  team: { name: string; role: string }[];
  faq: { q: string; a: string }[];
  steps: { title: string; text: string }[];
  voices: { quote: string; name: string; relation: string }[];
  admissions: { title: string; text: string; note: string };
  contact: { address: string; phone: string; email: string; hours: string; whatsapp: string };
  ages: string[];
  photos: { url: string; alt: string; caption: string }[];
}

const MONTHS = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];

type Blocks = Partial<{ [K in BlockType]: BlockContent<K> }>;

export interface PreschoolSource {
  tenantId: string; name: string; city: string | null; lang: Lang;
  blocks: RenderableBlock[]; header?: RenderableBlock; footer?: RenderableBlock;
  media: { key: string; alt?: string; caption?: string }[];
  whatsapp?: string;
}

/** The school's own content. */
export function contentFromBlocks(src: PreschoolSource): PreschoolContent {
  const b: Blocks = {};
  for (const x of [src.header, src.footer, ...src.blocks]) if (x && !(x.type in b)) (b as Record<string, unknown>)[x.type] = x.content;
  const t = (v: Parameters<typeof tr>[0]) => tr(v, src.lang);
  const hero = b.hero, desk = b.principal_desk, acad = b.academics, adm = b.admissions, fac = b.faculty, gal = b.gallery, foot = b.footer, head = b.header;
  const city = src.city ?? "";

  const photos: PreschoolContent["photos"] = [];
  const seen = new Set<string>();
  const add = (key: string | undefined, alt?: string, caption?: string) => {
    const url = siteImageUrl(src.tenantId, key);
    if (!url || seen.has(url)) return;
    seen.add(url);
    photos.push({ url, alt: alt ?? "", caption: caption ?? "" });
  };
  hero?.slides.forEach((s) => add(s.key, s.alt, s.caption ? t(s.caption) : undefined));
  add(hero?.imageKey, hero?.imageAlt);
  gal?.photos.forEach((p) => add(p.key, p.alt, p.caption ? t(p.caption) : undefined));
  src.media.forEach((m) => add(m.key, m.alt, m.caption));

  const notices = [...(b.notice_board?.notices ?? [])].sort((a, z) => Number(z.pinned) - Number(a.pinned) || z.date.localeCompare(a.date)).slice(0, 4);
  return {
    name: src.name, city,
    ticker: (head?.announcements ?? []).map(t).filter(Boolean).slice(0, 4),
    subline: [city, head?.affiliationNo ? `Affiliation No. ${head.affiliationNo}` : ""].filter(Boolean).join(" · "),
    tagline: t(head?.tagline) || t(hero?.motto),
    kicker: hero?.announcement ? t(hero.announcement.label) : t(hero?.motto) || (city ? `${city} · Pre-school` : "Pre-school"),
    headline: hero ? t(hero.headline) : src.name,
    lead: t(hero?.subheadline),
    cta: t(hero?.ctaLabel) || "Book a campus visit",
    cta2: "Our programmes",
    stats: (hero?.stats ?? []).map((s) => ({ value: s.value, label: t(s.label) })),
    about: {
      title: t(desk?.heading), text: t(desk?.message), text2: t(desk?.mission) || t(desk?.vision),
      points: (acad?.highlights ?? []).map(t).slice(0, 4),
      badge: (hero?.stats ?? []).find((s) => /yr|year/i.test(s.value + t(s.label)))?.value ?? "",
    },
    programmes: (acad?.stages ?? []).slice(0, 4).map((s) => ({ ages: s.grades ?? "", name: t(s.label), text: t(s.summary), points: s.subjects.slice(0, 3).map((x) => t(x)) })),
    why: (acad?.why ?? []).slice(0, 6).map((w) => ({ title: t(w.title), text: t(w.text) })),
    day: (acad?.day ?? []).slice(0, 5).map((d) => ({ time: d.time, title: t(d.title), text: t(d.text) })),
    notices: notices.map((n) => ({ day: n.date.slice(8, 10), mon: MONTHS[Number(n.date.slice(5, 7)) - 1] ?? "", title: t(n.title), text: n.category, tag: n.category })),
    facilities: (gal?.facilities ?? []).slice(0, 5).map((f) => ({ title: t(f.label), text: t(f.summary) })),
    activities: (acad?.activities ?? []).slice(0, 4).map((a) => ({ title: t(a.title), text: t(a.text) })),
    team: (fac?.members ?? []).slice(0, 4).map((m) => ({ name: m.name, role: t(m.role) })),
    faq: (adm?.faq ?? []).slice(0, 4).map((f) => ({ q: t(f.q), a: t(f.a) })),
    steps: (adm?.steps ?? []).slice(0, 4).map((s) => ({ title: t(s), text: "" })),
    voices: (fac?.testimonials ?? []).slice(0, 3).map((v) => ({ quote: t(v.quote), name: t(v.name), relation: v.relation ? t(v.relation) : "" })),
    admissions: { title: adm?.classesOpen.length ? `Admissions open: ${adm.classesOpen.join(", ")}` : "Admissions open", text: t(adm?.eligibility), note: "" },
    contact: {
      address: foot?.contact.address ?? "", phone: foot?.contact.phone ?? head?.phone ?? "", email: foot?.contact.email ?? "",
      hours: foot?.contact.hours ?? "", whatsapp: src.whatsapp ?? head?.whatsappNumber ?? "",
    },
    ages: (adm?.ageCriteria.length ? adm.ageCriteria.map((a) => `${a.grade} (${a.minAge})`) : (acad?.stages ?? []).map((s) => t(s.label))).slice(0, 6),
    photos,
  };
}

const SAMPLE_PHOTOS = ["ps-campus", "ps-little-team", "ps-energetic-explorers", "ps-library", "ps-little-discoverers", "ps-sports-day", "ps-diwali-event"];
const SAMPLE_ALTS = ["The school building and garden", "Children hugging in matching team shirts", "Children building together with colourful blocks",
  "A teacher reading with children in the library corner", "Children exploring a miniature garden together", "Children running on a colourful track",
  "Children decorating diyas at a festival activity"];
const SAMPLE_CAPTIONS = ["Our campus", "Friends", "Building blocks", "Reading corner", "Little discoverers", "Sports day", "Diwali"];
export const SAMPLE_PHOTO_SET = SAMPLE_PHOTOS.map((p, i) => ({ url: `/photos/school/${p}.webp`, alt: SAMPLE_ALTS[i] as string, caption: SAMPLE_CAPTIONS[i] as string }));

/** The sample pre-school shown on the demo, so a visitor sees every section of every design. */
export function sampleContent(name = "Little Sprouts Pre-School", hero: { headline?: string; lead?: string; kicker?: string; cta?: string; cta2?: string } = {}): PreschoolContent {
  return {
    name, city: "Lucknow", subline: "Lucknow · Sample school",
    ticker: ["Admissions open for the new session", "Free campus tour every Saturday", "Limited seats in Playgroup"], tagline: "Play-based early learning for ages 2 to 6",
    kicker: hero.kicker ?? "Lucknow · Early learning, ages 2 to 6",
    headline: hero.headline ?? "A gentle, joyful start to learning",
    lead: hero.lead ?? "Small groups, patient teachers and a day full of hands-on discovery, so your child arrives curious and goes home happy.",
    cta: hero.cta ?? "Book a campus visit", cta2: hero.cta2 ?? "Our programmes",
    stats: [{ value: "1:8", label: "Teacher to child ratio" }, { value: "12 yrs", label: "Of early-years teaching" }, { value: "4", label: "Age-based programmes" }, { value: "CCTV", label: "Monitored, secure campus" }],
    about: {
      title: "Where every child is known by name", badge: "12 yrs",
      text: "We are a small, family-run pre-school built around one idea: young children learn best by doing. Every day mixes story time, music, sensory play, art and time outdoors.",
      text2: "Our teachers are trained in early-years methods, work in pairs in every classroom and share a short note with parents each day.",
      points: ["Play-based, Montessori-inspired classrooms", "Two teachers in every room", "Daily parent updates", "Nutritious, hygienic snacks"],
    },
    programmes: [
      { ages: "2 to 3 years", name: "Playgroup", text: "A soft first step away from home: songs, sensory play and building friendships.", points: ["Sensory trays", "Rhymes and movement", "Settling-in support"] },
      { ages: "3 to 4 years", name: "Nursery", text: "Language, early numbers and creativity through stories, blocks and art.", points: ["Phonics through play", "Number games", "Art and clay"] },
      { ages: "4 to 5 years", name: "Junior KG", text: "Reading readiness, curious questions and early independence.", points: ["Reading corner", "Simple experiments", "Group projects"] },
      { ages: "5 to 6 years", name: "Senior KG", text: "Confident readers and writers, ready for primary school.", points: ["Handwriting", "Show and tell", "School readiness"] },
    ],
    why: [
      { title: "Safe and secure", text: "Gated entry, CCTV, verified pick-up and trained staff on every floor." },
      { title: "Small groups", text: "A low teacher-to-child ratio, so no child is lost in the crowd." },
      { title: "Learning by doing", text: "Hands-on activities in place of worksheets and rote memory." },
      { title: "Partners in learning", text: "Short daily updates and open parent meetings every term." },
      { title: "Healthy habits", text: "Balanced snacks, handwashing routines and plenty of outdoor time." },
      { title: "Caring teachers", text: "Warm, patient and trained to understand how little children grow." },
    ],
    day: [
      { time: "9:00", title: "Hello circle", text: "Song, names and a feelings check." }, { time: "9:30", title: "Free play", text: "Blocks, sand, dress-up." },
      { time: "10:15", title: "Snack time", text: "Hand wash and tiffin together." }, { time: "11:00", title: "Story & music", text: "Picture book, rhymes, dance." },
      { time: "11:45", title: "Goodbye song", text: "Hugs and a warm handover." },
    ],
    notices: [
      { day: "12", mon: "JAN", title: "Admissions open house", text: "Meet teachers and see the classrooms.", tag: "Admissions" },
      { day: "26", mon: "JAN", title: "Republic Day celebration", text: "Wear saffron, white or green.", tag: "Festival" },
      { day: "08", mon: "FEB", title: "Parent circle", text: "Morning talk on sleep and toilet learning.", tag: "Parents" },
      { day: "21", mon: "FEB", title: "Annual sports day", text: "Fun races for every age group.", tag: "Sports" },
    ],
    facilities: [
      { title: "Bright classrooms", text: "Child-sized furniture, natural light and clearly set-up learning corners." },
      { title: "Reading library", text: "A calm, cushioned corner with picture books in English and Hindi." },
      { title: "Play garden", text: "A shaded outdoor area for running, digging and growing plants." },
      { title: "Activity track", text: "A soft, coloured track for races, balance games and movement." },
      { title: "Sick room", text: "A quiet room with a first-aider on call." },
    ],
    activities: [
      { title: "Story and music", text: "Daily circle time with rhymes, stories and instruments." },
      { title: "Festival days", text: "Children take part in Diwali, Holi and Independence Day activities." },
      { title: "Nature play", text: "Planting, mud play and small garden discoveries." },
      { title: "Sports day", text: "Gentle races and team games that celebrate effort, not winning." },
    ],
    team: [{ name: "Anita Sharma", role: "Head of school" }, { name: "Ritu Mehra", role: "Nursery teacher" }, { name: "Priya Kapoor", role: "Playgroup teacher" }, { name: "Sunita Verma", role: "Activity coach" }],
    faq: [
      { q: "What age can my child join?", a: "Children from 2 years can join Playgroup. Nursery starts at 3 years." },
      { q: "Can I stay with my child on the first days?", a: "Yes. We plan short first days with a parent nearby until your child feels ready." },
      { q: "What should my child bring?", a: "A water bottle, a small tiffin, a spare set of clothes and a favourite comfort toy." },
      { q: "Is there transport?", a: "Yes, on set routes near the school, with a lady attendant on every van." },
    ],
    steps: [
      { title: "Send an enquiry", text: "Fill the short form or call us." }, { title: "Visit the campus", text: "Tour the campus and meet the teachers." },
      { title: "Meet the teachers", text: "A short, friendly chat with you and your child." }, { title: "Complete the form", text: "Submit the form and basic documents." },
    ],
    voices: [
      { quote: "Our daughter runs in every morning. The teachers know exactly how she likes to settle in.", name: "Sample parent", relation: "Parent of a Nursery student" },
      { quote: "Short daily notes and photos mean we never miss a moment of his day.", name: "Sample parent", relation: "Parent of a Playgroup student" },
      { quote: "Gentle, patient and organised. She was ready for big school.", name: "Sample parent", relation: "Parent of a Junior KG student" },
    ],
    admissions: { title: "Admissions open for 2027", text: "Visit the campus, meet the teachers and see a classroom in action. We will guide you through every step.", note: "Seats are limited in every programme." },
    contact: { address: "12 Garden Road, Gomti Nagar, Lucknow 226010", phone: "+91 98765 43210", email: "hello@example.in", hours: "Mon to Sat, 8:30am to 4:00pm", whatsapp: "+91 98765 43210" },
    ages: ["2 to 3 years", "3 to 4 years", "4 to 5 years", "5 to 6 years"],
    photos: SAMPLE_PHOTO_SET,
  };
}

const digits = (s: string) => s.replace(/\D/g, "");

/** Flatten content into the slot values the designs use. */
export function toValues(c: PreschoolContent, year = new Date().getFullYear()): Values {
  const v: Record<string, string> = {
    name: c.name, initial: (c.name.trim()[0] ?? "").toUpperCase(), city: c.city, subline: c.subline, tagline: c.tagline,
    kicker: c.kicker, headline: c.headline, lead: c.lead, cta: c.cta, cta2: c.cta2,
    "about.title": c.about.title || "A warm first school for your little one", "about.text": c.about.text, "about.text2": c.about.text2, "about.badge": c.about.badge,
    "programmes.title": "The right class for every age", "programmes.lead": "Small-group programmes designed around how young children really learn.",
    "why.title": "Why parents choose us", "day.title": "A day at school", "notices.title": "What is happening at school", "notices.count": `${c.notices.length} notice${c.notices.length === 1 ? "" : "s"}`,
    "facilities.title": "Our campus", "facilities.lead": "Calm, bright spaces designed at a child's height.",
    "activities.title": "A day full of doing", "activities.lead": "Activities that turn curiosity into confidence.",
    "team.title": "The teachers your child will know", "team.lead": "", "faq.title": "Questions parents often ask", "gallery.title": "Moments from school",
    "steps.title": "Joining us takes a few easy steps", "voices.title": "Words from parents",
    "admissions.title": c.admissions.title, "admissions.text": c.admissions.text, "admissions.note": c.admissions.note,
    "contact.address": c.contact.address, "contact.phone": c.contact.phone, "contact.email": c.contact.email, "contact.hours": c.contact.hours,
    "contact.telHref": c.contact.phone ? `tel:+${digits(c.contact.phone).replace(/^0/, "91")}` : "#admissions",
    "contact.mailHref": c.contact.email ? `mailto:${c.contact.email}` : "#admissions",
    "contact.whatsappHref": c.contact.whatsapp ? `https://wa.me/${digits(c.contact.whatsapp).length === 10 ? "91" : ""}${digits(c.contact.whatsapp)}` : "#admissions",
    copyright: `© ${year} ${c.name}`, fine: `© ${year} ${c.name}`,
    // Indian sessions start in April: from October, admissions are for next year's session.
    admYear: String(new Date().getMonth() >= 9 ? year + 1 : year),
  };
  c.ticker.forEach((x, i) => { v[`ticker.${i}`] = x; });
  const list = <T,>(fam: string, items: T[], fields: (x: T) => Record<string, string>) => {
    items.forEach((x, i) => {
      const f = fields(x);
      if (!Object.values(f).some(Boolean)) return;
      v[`${fam}.${i}`] = "1";
      for (const [k, val] of Object.entries(f)) v[`${fam}.${i}.${k}`] = val;
    });
    if (items.length) v[`has.${fam}`] = "1";
  };
  list("stats", c.stats, (s) => ({ value: s.value, label: s.label }));
  c.about.points.forEach((p, i) => { v[`about.points.${i}`] = p; });
  list("programmes", c.programmes, (p) => ({ ages: p.ages, name: p.name, text: p.text }));
  c.programmes.forEach((p, i) => p.points.forEach((x, j) => { v[`programmes.${i}.points.${j}`] = x; }));
  list("why", c.why, (w) => ({ title: w.title, text: w.text }));
  list("day", c.day, (d) => ({ time: d.time, title: d.title, text: d.text }));
  list("notices", c.notices, (n) => ({ day: n.day, mon: n.mon, title: n.title, text: n.text }));
  list("events", c.notices.slice(0, 3), (n) => ({ tag: n.tag, title: n.title, text: n.text }));
  list("facilities", c.facilities, (f) => ({ title: f.title, text: f.text }));
  list("activities", c.activities, (a) => ({ title: a.title, text: a.text }));
  list("team", c.team, (m) => ({ name: m.name, role: m.role, initials: m.name.split(/\s+/).map((w) => w[0] ?? "").join("").slice(0, 2).toUpperCase() }));
  list("faq", c.faq, (f) => ({ q: f.q, a: f.a }));
  list("steps", c.steps, (s) => ({ title: s.title, text: s.text }));
  list("voices", c.voices, (q) => ({ quote: q.quote, name: q.name, relation: q.relation }));
  c.ages.forEach((a, i) => { v[`ages.${i}`] = a; });
  if (c.photos.length) v["has.gallery"] = "1";
  const pool = c.photos.length ? c.photos : SAMPLE_PHOTO_SET;
  for (let i = 0; i < 7; i++) {
    const p = pool[i % pool.length] as PreschoolContent["photos"][number];
    v[`photo.${i}.src`] = p.url; v[`photo.${i}.url`] = p.url; v[`photo.${i}.alt`] = p.alt; v[`photo.${i}.caption`] = p.caption;
  }
  return v;
}
