/**
 * Aira's answer engine: everything it says comes from one school's "pack" of facts, notices, calendar and handbook
 * passages. Pure and synchronous (no I/O), so an answer takes well under a millisecond once the pack is in memory.
 *
 * Retrieval: BM25 over the pack with English, Hindi and Hinglish synonyms. Special intents (closures, exams,
 * contact) check live notices first. If nothing in the pack is a good match, the engine says so and offers to
 * connect the visitor to the school; it never fills a gap with a guess about fees, dates or holidays.
 */
import { CLOSURE_CATEGORIES, noticeCategoryLabel, quickAction, type FactTopic } from "./catalog";
import { personalKind, type PersonalKind } from "./personal";

// ---------------------------------------------------------------------------
// Pack
// ---------------------------------------------------------------------------
export type Audience = "public" | "students_parents" | "staff_only";
export interface PackFact { id: string; topic: FactTopic; question: string; answer: string; question_hi?: string | null; answer_hi?: string | null; keywords: string[]; audience: Audience; link_url?: string | null }
export interface PackNotice { id: string; title: string; body: string; category: string; priority: "normal" | "important" | "urgent"; publish_at: string; expires_at: string | null; audience_roles: string[]; link_url?: string | null; circular_no?: string | null }
export interface PackEvent { id: string; title: string; event_type: string; starts_on: string; ends_on: string; audience: string }
export interface PackPassage { id: string; title: string; category: string; audience: Audience; content: string }
export interface PackContact { phone?: string | null; phoneAlt?: string | null; email?: string | null; whatsapp?: string | null; address?: string | null; mapUrl?: string | null; hours?: string | null }
export interface KnowledgePack {
  tenantId: string; schoolName: string; assistantName: string;
  contact: PackContact; facts: PackFact[]; notices: PackNotice[]; events: PackEvent[]; passages: PackPassage[];
  handover: boolean; leadCapture: boolean; builtAt: number;
}

export type Viewer = "public" | "parent" | "student" | "staff";
export type Block =
  | { type: "steps"; title?: string; items: string[] }
  | { type: "notice"; id: string; title: string; body: string; category: string; categoryLabel: string; priority: string; date: string; until?: string | null; link?: string | null }
  | { type: "contact"; phone?: string | null; email?: string | null; whatsapp?: string | null; address?: string | null; mapUrl?: string | null; hours?: string | null }
  | { type: "dates"; title: string; items: { label: string; date: string }[] }
  | { type: "link"; label: string; href: string }
  | { type: "handover"; reason: string; kind?: "fees" | "complaint" | "general" };
export interface Source { kind: "notice" | "fact" | "calendar" | "handbook" | "contact"; label: string; official: boolean }
export interface Answer {
  text: string; blocks: Block[]; sources: Source[]; suggestions: string[];
  grounded: boolean; topic: string; official: boolean; matchedIds: string[];
}

// ---------------------------------------------------------------------------
// Text
// ---------------------------------------------------------------------------
const STOP = new Set("a an the is are am was were be to of for in on at by and or my me i we you your our it this that what when where which who how do does did can could will would please tell about have has had any there get need want know give show school schools list much many also us like some kindly sir madam mam hello hi kya hai hain ka ki ke ko mein me se aur ya kaise kab kahan kitna kitni batao bataiye mujhe hum aap का की के को में से और है हैं क्या कैसे कब कहाँ कितना कितनी बताइए".split(" "));
const SYN: Record<string, string> = {
  fee: "fees", fees: "fees", charges: "fees", tuition: "fees", cost: "fees", price: "fees", payment: "fees", pay: "fees", paise: "fees", shulk: "fees", फीस: "fees", शुल्क: "fees",
  admission: "admission", admissions: "admission", admit: "admission", enrol: "admission", enroll: "admission", enrollment: "admission", enrolment: "admission", dakhila: "admission", pravesh: "admission", प्रवेश: "admission", दाखिला: "admission", apply: "admission", application: "admission", registration: "admission", register: "admission",
  timing: "timing", timings: "timing", time: "timing", hours: "timing", schedule: "timing", samay: "timing", समय: "timing", open: "timing", close: "timing", start: "timing", starts: "timing",
  holiday: "holiday", holidays: "holiday", vacation: "holiday", chutti: "holiday", chhutti: "holiday", छुट्टी: "holiday", closed: "holiday", off: "holiday", band: "holiday",
  bus: "transport", buses: "transport", van: "transport", transport: "transport", pickup: "transport", drop: "transport", route: "transport", routes: "transport", बस: "transport",
  address: "location", where: "location", location: "location", map: "location", directions: "location", pata: "location", पता: "location", kahan: "location",
  phone: "contact", number: "contact", call: "contact", email: "contact", mail: "contact", contact: "contact", whatsapp: "contact", sampark: "contact", संपर्क: "contact",
  document: "documents", documents: "documents", papers: "documents", certificate: "documents", certificates: "documents", tc: "documents", birth: "documents", aadhaar: "documents", aadhar: "documents",
  age: "eligibility", eligible: "eligibility", eligibility: "eligibility", criteria: "eligibility", umar: "eligibility", उम्र: "eligibility", years: "eligibility",
  exam: "exam", exams: "exam", examination: "exam", examinations: "exam", test: "exam", tests: "exam", pariksha: "exam", परीक्षा: "exam", datesheet: "exam",
  result: "result", results: "result", marks: "result",
  uniform: "uniform", dress: "uniform", vardi: "uniform", वर्दी: "uniform",
  facility: "facility", facilities: "facility", lab: "facility", labs: "facility", library: "facility", playground: "facility", sports: "facility", smart: "facility", suvidha: "facility", सुविधा: "facility",
  class: "class", classes: "class", grade: "class", grades: "class", programme: "class", programmes: "class", program: "class", programs: "class", nursery: "class", lkg: "class", ukg: "class", kaksha: "class", कक्षा: "class",
  event: "event", events: "event", function: "event", celebration: "event", activity: "event", activities: "event", karyakram: "event",
  ptm: "ptm", meeting: "ptm", teacher: "ptm",
  tomorrow: "tomorrow", kal: "tomorrow", कल: "tomorrow", today: "today", aaj: "today", आज: "today",
};
export function tokens(text: string): string[] {
  const out: string[] = [];
  for (const raw of text.toLowerCase().normalize("NFC").split(/[^\p{L}\p{N}\p{M}]+/u)) {
    if (!raw || STOP.has(raw)) continue;
    let w = raw;
    if (SYN[w]) { out.push(SYN[w]!); continue; }
    if (/^[a-z]+$/.test(w) && w.length > 4) w = w.replace(/(ing|ies|es|s)$/, (m) => (m === "ies" ? "y" : ""));
    out.push(SYN[w] ?? w);
  }
  return out;
}

// ---------------------------------------------------------------------------
// Index (BM25)
// ---------------------------------------------------------------------------
interface Doc { id: string; kind: "fact" | "notice" | "passage"; topic: string; len: number; tf: Map<string, number> }
export interface PackIndex { docs: Doc[]; df: Map<string, number>; avgLen: number; facts: Map<string, PackFact>; notices: Map<string, PackNotice>; passages: Map<string, PackPassage> }

function docFrom(id: string, kind: Doc["kind"], topic: string, parts: [string, number][]): Doc {
  const tf = new Map<string, number>();
  let len = 0;
  for (const [text, weight] of parts) for (const t of tokens(text)) { tf.set(t, (tf.get(t) ?? 0) + weight); len += 1; }
  return { id, kind, topic, len: Math.max(len, 1), tf };
}

export function buildIndex(pack: KnowledgePack): PackIndex {
  const docs: Doc[] = [
    ...pack.facts.map((f) => docFrom(f.id, "fact", f.topic, [[f.question, 3], [f.keywords.join(" "), 3], [f.topic.replace("_", " "), 2], [f.question_hi ?? "", 3], [f.answer, 1], [f.answer_hi ?? "", 1]])),
    ...pack.notices.map((n) => docFrom(n.id, "notice", n.category, [[n.title, 3], [noticeCategoryLabel(n.category), 2], [n.body, 1]])),
    ...pack.passages.map((p) => docFrom(p.id, "passage", p.category, [[p.title, 2], [p.content, 1]])),
  ];
  const df = new Map<string, number>();
  for (const d of docs) for (const t of d.tf.keys()) df.set(t, (df.get(t) ?? 0) + 1);
  return {
    docs, df, avgLen: docs.reduce((s, d) => s + d.len, 0) / Math.max(docs.length, 1),
    facts: new Map(pack.facts.map((f) => [f.id, f])), notices: new Map(pack.notices.map((n) => [n.id, n])), passages: new Map(pack.passages.map((p) => [p.id, p])),
  };
}

function search(index: PackIndex, q: string[], allow: (d: Doc) => boolean): { doc: Doc; score: number }[] {
  const N = index.docs.length, k1 = 1.2, b = 0.75;
  const uniq = [...new Set(q)];
  const out: { doc: Doc; score: number }[] = [];
  for (const d of index.docs) {
    if (!allow(d)) continue;
    let s = 0, hits = 0;
    for (const t of uniq) {
      const f = d.tf.get(t);
      if (!f) continue;
      hits++;
      const n = index.df.get(t) ?? 0;
      const idf = Math.log(1 + (N - n + 0.5) / (n + 0.5));
      s += idf * ((f * (k1 + 1)) / (f + k1 * (1 - b + (b * d.len) / index.avgLen)));
    }
    // reward covering more of the question, so "bus fee" prefers the fact about bus fees over any fee fact
    // a long question matching on one incidental word is not a match
    if (s > 0 && (uniq.length < 3 || hits / uniq.length >= 0.34)) out.push({ doc: d, score: s * (0.6 + 0.4 * (hits / uniq.length)) });
  }
  return out.sort((a, b2) => b2.score - a.score);
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------
const ymd = (d: Date) => d.toISOString().slice(0, 10);
export function istToday(now = new Date()): Date { return new Date(now.getTime() + 5.5 * 3600_000); }
const fmtDate = (iso: string) => new Date(iso.length === 10 ? `${iso}T00:00:00Z` : iso).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: iso.length === 10 ? "UTC" : "Asia/Kolkata" });

export function viewerSees(audience: Audience, viewer: Viewer) {
  if (audience === "public") return true;
  if (audience === "students_parents") return viewer !== "public";
  return viewer === "staff";
}
export function noticeVisible(n: PackNotice, viewer: Viewer, now = new Date()) {
  if (new Date(n.publish_at) > now) return false;
  if (n.expires_at && new Date(n.expires_at) <= now) return false; // expired notices are never "current"
  const r = n.audience_roles;
  if (r.includes("all")) return true;
  if (viewer === "public") return false;
  if (viewer === "staff") return true;
  return r.includes(viewer);
}

/** Splits "1. Enquiry\n2. Visit" or bullet lines into steps; returns null for ordinary prose. */
export function asSteps(text: string): { intro: string; items: string[] } | null {
  const lines = text.split(/\n+/).map((l) => l.trim()).filter(Boolean);
  const isItem = (l: string) => /^(\d{1,2}[.)]|[-•*]|step \d+[:.)])\s+/i.test(l);
  const items = lines.filter(isItem).map((l) => l.replace(/^(\d{1,2}[.)]|[-•*]|step \d+[:.)])\s+/i, ""));
  if (items.length < 2) return null;
  return { intro: lines.filter((l) => !isItem(l)).join(" "), items: items.slice(0, 12) };
}

function contactBlock(c: PackContact): Block | null {
  if (!c.phone && !c.email && !c.whatsapp && !c.address && !c.mapUrl) return null;
  return { type: "contact", phone: c.phone, email: c.email, whatsapp: c.whatsapp, address: c.address, mapUrl: c.mapUrl, hours: c.hours };
}
function noticeBlock(n: PackNotice): Block {
  return { type: "notice", id: n.id, title: n.title, body: n.body.length > 600 ? `${n.body.slice(0, 597)}…` : n.body, category: n.category, categoryLabel: noticeCategoryLabel(n.category), priority: n.priority, date: fmtDate(n.publish_at), until: n.expires_at ? fmtDate(n.expires_at) : null, link: n.link_url ?? null };
}
const official = (n: PackNotice): Source => ({ kind: "notice", label: `Official notice${n.circular_no ? ` ${n.circular_no}` : ""} · ${fmtDate(n.publish_at)}`, official: true });

/** Suggestions only for topics this school has actually filled in, so a tap never leads to "I don't know". */
export function suggestFor(pack: KnowledgePack, viewer: Viewer, topic: string, exclude: string[] = []): string[] {
  const has = new Set(pack.facts.filter((f) => viewerSees(f.audience, viewer)).map((f) => f.topic as string));
  if (pack.contact.phone || pack.contact.address) has.add("contact");
  const related: Record<string, string[]> = {
    admissions: ["eligibility", "documents", "fees", "visit"], eligibility: ["documents", "admissions", "fees"], documents: ["admissions", "eligibility"],
    fees: ["transport", "admissions", "contact"], transport: ["fees", "timings"], timings: ["calendar", "transport"],
    calendar: ["exams", "events"], exams: ["calendar", "events"], facilities: ["campus", "programmes"], programmes: ["eligibility", "fees", "facilities"],
    contact: ["location", "timings"], greeting: ["admissions", "notices", "fees"], unknown: ["notices", "admissions", "fees", "contact"], notices: ["calendar", "admissions", "contact"],
  };
  const pool = [...(related[topic] ?? []), "admissions", "fees", "timings", "facilities", "transport", "eligibility", "documents"];
  const ask: Record<string, string> = {
    eligibility: "Age criteria", documents: "Required documents", fees: "Fee details", admissions: "Admission steps", transport: "School transport",
    timings: "School timings", calendar: "School calendar", exams: "Exam dates", events: "Upcoming events", facilities: "Facilities",
    programmes: "Classes offered", campus: "About the campus", notices: "Latest notices", contact: "Contact the school", location: "Location & map", visit: "Book a campus visit",
  };
  const out: string[] = [];
  for (const t of pool) {
    const ok = t === "notices" ? pack.notices.some((n) => noticeVisible(n, viewer)) : t === "visit" ? pack.handover : t === "location" ? !!(pack.contact.address || pack.contact.mapUrl) : has.has(t) || (t === "calendar" && pack.events.length > 0);
    if (ok && ask[t] && !exclude.includes(ask[t]!) && !out.includes(ask[t]!) && t !== topic) out.push(ask[t]!);
    if (out.length === 3) break;
  }
  return out;
}

// ---------------------------------------------------------------------------
// Intents
// ---------------------------------------------------------------------------
const GREETING = /^(hi+|hello+|hey+|namaste|namaskar|good (morning|afternoon|evening)|नमस्ते|hii+)\b[\s!.]*$/i;
const THANKS = /^(thanks?|thank you|thx|dhanyavaad|shukriya|ok(ay)?|great|nice|धन्यवाद)\b[\s!.]*$/i;
const CLOSURE = /\b(closed|close|open|holiday|chutti|chhutti|off|band|leave|school (hai|h|open)|rain|weather)\b.*\b(tomorrow|today|kal|aaj|monday|tuesday|wednesday|thursday|friday|saturday|\d{1,2}(st|nd|rd|th)?)\b|\b(tomorrow|today|kal|aaj)\b.*\b(closed|open|holiday|chutti|chhutti|off|band|school)\b|छुट्टी|बंद/i;
const EXAMS = /\b(exam|exams|examination|test|pariksha|datesheet|date sheet)\b|परीक्षा/i;
const RESULTS = /\b(result|results)\b/i;
const CONTACT = /\b(contact|phone|number|call|email|mail|whatsapp|address|location|where is|map|directions|reach)\b|संपर्क|पता|फोन/i;
const ABOUT = /\b(about (the |your |this )?school|tell me about|introduce|overview|who are you people)\b/i;
const NOTICES = /\b(notice|notices|circular|circulars|announcement|announcements|news|latest|update|updates|what'?s new)\b|सूचना|नोटिस/i;
const HUMAN = /\b(talk to|speak to|connect me|human|person|staff|call me|callback|call back|complain|complaint)\b/i;

function closureAnswer(pack: KnowledgePack, viewer: Viewer, q: string, now: Date): Answer | null {
  if (!CLOSURE.test(q)) return null;
  const today = istToday(now);
  const target = /\b(today|aaj)\b|आज/i.test(q) ? today : new Date(today.getTime() + 86_400_000);
  const day = ymd(target);
  const label = /\b(today|aaj)\b|आज/i.test(q) ? "today" : "tomorrow";
  const notices = pack.notices.filter((n) => noticeVisible(n, viewer, now) && CLOSURE_CATEGORIES.has(n.category) && !n.id.startsWith("site-"))
    .sort((a, b) => (a.priority === "urgent" ? -1 : 0) - (b.priority === "urgent" ? -1 : 0) || b.publish_at.localeCompare(a.publish_at));
  const holidays = pack.events.filter((e) => e.starts_on <= day && e.ends_on >= day && ["holiday", "restricted_holiday", "vacation"].includes(e.event_type) && (e.audience === "all" || viewer !== "public"));
  const timing = pack.facts.find((f) => f.topic === "timings" && viewerSees(f.audience, viewer));
  if (notices.length || holidays.length) {
    const blocks: Block[] = [...notices.slice(0, 2).map(noticeBlock)];
    if (holidays.length) blocks.push({ type: "dates", title: "School calendar", items: holidays.map((h) => ({ label: h.title, date: h.starts_on === h.ends_on ? fmtDate(h.starts_on) : `${fmtDate(h.starts_on)} – ${fmtDate(h.ends_on)}` })) });
    const lead = holidays.length
      ? `Yes. ${fmtDate(day)} is marked as ${holidays[0]!.title} in the school calendar.`
      : `Here is the latest official notice from ${pack.schoolName}. Please read it for ${label}'s arrangements.`;
    return { text: lead, blocks, sources: [...notices.slice(0, 2).map(official), ...(holidays.length ? [{ kind: "calendar" as const, label: "School calendar", official: true }] : [])], suggestions: suggestFor(pack, viewer, "calendar"), grounded: true, topic: "calendar", official: true, matchedIds: [...notices.map((n) => n.id), ...holidays.map((h) => h.id)] };
  }
  const c = contactBlock(pack.contact);
  return {
    text: `There is no closure notice or holiday in the school calendar for ${label} (${fmtDate(day)}), so the school follows its normal schedule.${timing ? ` ${timing.answer}` : ""} If the weather changes suddenly, the school will post an official notice here.`,
    blocks: c ? [c] : [], sources: [{ kind: "calendar", label: "Checked official notices and the school calendar", official: true }],
    suggestions: suggestFor(pack, viewer, "calendar"), grounded: true, topic: "calendar", official: true, matchedIds: [],
  };
}

function examsAnswer(pack: KnowledgePack, viewer: Viewer, q: string, now: Date): Answer | null {
  if (!EXAMS.test(q) && !RESULTS.test(q)) return null;
  const cats = RESULTS.test(q) && !EXAMS.test(q) ? ["exam_results"] : ["exam_schedule", "exam", "exam_results"];
  const notices = pack.notices.filter((n) => noticeVisible(n, viewer, now) && cats.includes(n.category)).sort((a, b) => b.publish_at.localeCompare(a.publish_at));
  if (!notices.length) return null; // fall through to facts (e.g. an "exams" fact about the exam pattern)
  return { text: `The current official ${cats[0] === "exam_results" ? "results" : "examination"} notice from ${pack.schoolName}:`, blocks: notices.slice(0, 2).map(noticeBlock), sources: notices.slice(0, 2).map(official), suggestions: suggestFor(pack, viewer, "exams"), grounded: true, topic: "exams", official: true, matchedIds: notices.map((n) => n.id) };
}

function contactAnswer(pack: KnowledgePack, viewer: Viewer, q: string): Answer | null {
  if (!CONTACT.test(q)) return null;
  const c = contactBlock(pack.contact);
  if (!c) return null;
  const where = /\b(address|location|where|map|directions|reach)\b|पता/i.test(q);
  const text = where && pack.contact.address ? `${pack.schoolName} is at ${pack.contact.address}.` : `You can reach ${pack.schoolName} here:`;
  return { text, blocks: [c], sources: [{ kind: "contact", label: "School contact details", official: true }], suggestions: suggestFor(pack, viewer, "contact"), grounded: true, topic: "contact", official: true, matchedIds: [] };
}

// ---------------------------------------------------------------------------
// Answer
// ---------------------------------------------------------------------------
const MIN_SCORE = 1.6;

function noticesAnswer(pack: KnowledgePack, index: PackIndex, viewer: Viewer, q: string, now: Date): Answer | null {
  if (!NOTICES.test(q)) return null;
  const visible = pack.notices.filter((n) => noticeVisible(n, viewer, now))
    .sort((a, b) => (b.priority === "urgent" ? 1 : 0) - (a.priority === "urgent" ? 1 : 0) || b.publish_at.localeCompare(a.publish_at));
  if (!visible.length) return { text: `There are no current notices from ${pack.schoolName} right now. New notices appear here as soon as the school posts them.`, blocks: [], sources: [], suggestions: suggestFor(pack, viewer, "notices"), grounded: true, topic: "notices", official: false, matchedIds: [] };
  // "notice about exams" → the matching notice; "latest notices" → the three newest
  const rest = tokens(q.replace(NOTICES, " ")).filter((t) => t.length > 2);
  const hit = rest.length ? search(index, rest, (d) => d.kind === "notice" && visible.some((n) => n.id === d.id))[0] : undefined;
  const pick = hit && hit.score >= MIN_SCORE ? [index.notices.get(hit.doc.id)!] : visible.slice(0, 3);
  return { text: pick.length === 1 ? `Here is the official notice from ${pack.schoolName}:` : `The latest notices from ${pack.schoolName}:`, blocks: pick.map(noticeBlock), sources: pick.map(official), suggestions: suggestFor(pack, viewer, "notices"), grounded: true, topic: "notices", official: true, matchedIds: pick.map((n) => n.id) };
}

/** Three ways of saying "I don't know", chosen by the question, so a run of unknowns doesn't read like a loop. */
const UNKNOWN = [
  "I don't have official information about that yet. I don't want to guess, so the school office is the best place to ask.",
  "That isn't in the information the school has shared with me yet, so I won't guess. The school office can tell you for sure.",
  "I couldn't find that in the school's official information. Rather than guess, please check with the school office.",
];
const pickUnknown = (q: string) => UNKNOWN[[...q].reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) >>> 0, 7) % UNKNOWN.length]!;

/** A question about one person's own records: never answered from data, always routed to the school (lib/aira/personal.ts). */
function personalAnswer(pack: KnowledgePack, viewer: Viewer, kind: PersonalKind, hi: boolean): Answer {
  const c = contactBlock(pack.contact);
  const parent = viewer === "parent" || viewer === "student";
  const text = parent
    ? (hi ? `आपके बच्चे की फ़ीस, उपस्थिति और परिणाम आपके डैशबोर्ड पर हैं। किसी और बात के लिए ${pack.schoolName} को अनुरोध भेजें, कार्यालय आपसे संपर्क करेगा।`
          : `Your child's fees, attendance and results are on your dashboard. For anything else, send ${pack.schoolName} a request and the office will get back to you.`)
    : (hi ? `यह आपकी निजी जानकारी से जुड़ा है, इसलिए मैं इसे यहाँ नहीं देख सकती। अपना नाम, मोबाइल नंबर, ईमेल और ज़रूरत बताइए, ${pack.schoolName} का कार्यालय आपसे संपर्क करेगा। अभिभावक पोर्टल में लॉगिन करके भी फ़ीस और उपस्थिति देख सकते हैं।`
          : `That's about your own records, so I can't look it up in this chat: I only have ${pack.schoolName}'s public information and never show a child's details here. Share your name, mobile number, email and what you need, and the school office will get back to you. Parents can also see fees and attendance after signing in to the parent portal.`);
  return {
    text, blocks: [...(pack.handover ? [{ type: "handover" as const, reason: "personal", kind }] : []), ...(c ? [c] : [])],
    sources: [], suggestions: suggestFor(pack, viewer, "unknown"), grounded: true, topic: "personal", official: false, matchedIds: [],
  };
}

export function answer(pack: KnowledgePack, index: PackIndex, question: string, viewer: Viewer, opts: { lang?: string; now?: Date } = {}): Answer {
  const now = opts.now ?? new Date();
  const q = question.trim();
  const hi = opts.lang === "hi";
  if (GREETING.test(q)) return { text: hi ? `नमस्ते! मैं ${pack.assistantName} हूँ। प्रवेश, फ़ीस, समय या स्कूल के बारे में कुछ भी पूछिए।` : `Namaste! I'm ${pack.assistantName}. Ask me about admissions, fees, timings or anything else about ${pack.schoolName}.`, blocks: [], sources: [], suggestions: suggestFor(pack, viewer, "greeting"), grounded: true, topic: "greeting", official: false, matchedIds: [] };
  if (THANKS.test(q)) return { text: hi ? "आपका स्वागत है! और कुछ पूछना हो तो बताइए।" : "You're welcome! Is there anything else you'd like to know?", blocks: [], sources: [], suggestions: suggestFor(pack, viewer, "greeting"), grounded: true, topic: "greeting", official: false, matchedIds: [] };

  const personal = personalKind(q);
  if (personal) return personalAnswer(pack, viewer, personal, hi);

  const special = closureAnswer(pack, viewer, q, now) ?? examsAnswer(pack, viewer, q, now) ?? noticesAnswer(pack, index, viewer, q, now) ?? (/\b(phone|number|email|whatsapp|address|contact|location|where is|map)\b|संपर्क|पता|फोन/i.test(q) && !/\b(bus|transport|fee|fees|admission)\b/i.test(q) ? contactAnswer(pack, viewer, q) : null);
  if (special) return special;

  if (ABOUT.test(q) && !tokens(q).length) {
    const about = pack.facts.find((f) => f.id === "site-glance" && viewerSees(f.audience, viewer)) ?? pack.facts.find((f) => f.topic === "general" && viewerSees(f.audience, viewer));
    if (about) return { text: about.answer, blocks: [], sources: [{ kind: "fact", label: "School information", official: true }], suggestions: suggestFor(pack, viewer, "general"), grounded: true, topic: "general", official: true, matchedIds: [about.id] };
  }
  const hits = search(index, tokens(q), (d) => {
    if (d.kind === "fact") { const f = index.facts.get(d.id); return !!f && viewerSees(f.audience, viewer); }
    if (d.kind === "notice") { const n = index.notices.get(d.id); return !!n && noticeVisible(n, viewer, now); }
    const p = index.passages.get(d.id); return !!p && viewerSees(p.audience, viewer);
  });
  const best = hits[0];
  if (!best || best.score < MIN_SCORE) {
    const contact = contactAnswer(pack, viewer, q);
    if (contact) return contact;
    const c = contactBlock(pack.contact);
    const wantsHuman = HUMAN.test(q);
    return {
      text: wantsHuman
        ? `I can connect you with ${pack.schoolName}. Leave your number and the right person will call you back.`
        : pickUnknown(q.toLowerCase()),
      blocks: [...(c ? [c] : []), ...(pack.handover ? [{ type: "handover" as const, reason: wantsHuman ? "requested" : "unanswered" }] : [])],
      sources: [], suggestions: suggestFor(pack, viewer, "unknown"), grounded: wantsHuman, topic: wantsHuman ? "handover" : "unknown", official: false, matchedIds: [],
    };
  }

  const blocks: Block[] = [], sources: Source[] = [];
  let text = "", topic = best.doc.topic, isOfficial = false;
  const matched = [best.doc.id];
  if (best.doc.kind === "fact") {
    const f = index.facts.get(best.doc.id)!;
    const body = (hi && f.answer_hi) || f.answer;
    const steps = asSteps(body);
    if (steps) { text = steps.intro || f.question.replace(/\?$/, ":"); blocks.push({ type: "steps", items: steps.items }); }
    else text = body;
    if (f.link_url) blocks.push({ type: "link", label: "Read more", href: f.link_url });
    if (f.topic === "contact") { const c = contactBlock(pack.contact); if (c) blocks.push(c); }
    sources.push({ kind: "fact", label: "School information", official: true });
    // a closely related second fact ("fees" + "bus fees") is offered as a follow-up, not merged into the answer
  } else if (best.doc.kind === "notice") {
    const n = index.notices.get(best.doc.id)!;
    text = `Here is the official notice from ${pack.schoolName}:`;
    blocks.push(noticeBlock(n)); sources.push(official(n)); isOfficial = true; topic = n.category;
  } else {
    const p = index.passages.get(best.doc.id)!;
    const steps = asSteps(p.content);
    text = steps ? (steps.intro || `From "${p.title}":`) : p.content.length > 700 ? `${p.content.slice(0, 697)}…` : p.content;
    if (steps) blocks.push({ type: "steps", title: p.title, items: steps.items });
    sources.push({ kind: "handbook", label: p.title, official: true });
  }
  // A live urgent notice on the same topic is always shown alongside, so a stale fact never stands alone.
  const urgent = pack.notices.find((n) => n.priority === "urgent" && noticeVisible(n, viewer, now) && hits.some((h) => h.doc.id === n.id) && n.id !== best.doc.id);
  if (urgent) { blocks.push(noticeBlock(urgent)); sources.push(official(urgent)); matched.push(urgent.id); }
  const qa = quickAction(topic);
  return { text, blocks, sources, suggestions: suggestFor(pack, viewer, qa?.topic ?? topic), grounded: true, topic, official: isOfficial || sources.some((s) => s.kind === "notice"), matchedIds: matched };
}

/** Grounded snippets for an optional language model rewrite (never used to add facts). */
export function snippetsFor(a: Answer): string[] {
  const out = [a.text];
  for (const b of a.blocks) {
    if (b.type === "steps") out.push(b.items.map((s, i) => `${i + 1}. ${s}`).join("\n"));
    if (b.type === "notice") out.push(`Notice "${b.title}" (${b.date}): ${b.body}`);
    if (b.type === "dates") out.push(b.items.map((d) => `${d.label}: ${d.date}`).join("; "));
  }
  return out;
}
