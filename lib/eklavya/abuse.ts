import { SUPPORT_EMAIL } from "./config";

/**
 * Abusive-language handling for Eklavya (shared approach with GateIQ's assistant). Pure functions: no database, no network.
 *
 * What it does: a visitor's message is checked BEFORE it reaches the model. Severe abuse (slurs, sexual abuse, threats) earns a fixed warning; the third time the chat is
 * closed and the student's contact details are put on Eklavya's block list. Mild rudeness ("stupid", "useless") is not a strike: Eklavya stays calm and keeps helping.
 *
 * How it matches: WHOLE WORDS only, after undoing common disguises (capital letters, repeated letters "fuuuck", leet digits "sh1t", spaced letters "f u c k", masked
 * letters "f*ck"). Whole-word matching is deliberate: it never fires inside a harmless word ("class", "assignment", "Gandhi", "analysis", "Dickens", "cocktail").
 * It is a filter, not a judge: it will miss creative spellings, and an administrator reviews every lock.
 */
export type AbuseLevel = "none" | "mild" | "severe" | "threat";

// Severe: slurs and sexual abuse in English and Hindi/Hinglish. Stored lower-case; compared after the same normalisation (repeats collapsed).
const SEVERE = [
  "fuck", "fucker", "fucking", "fucked", "motherfucker", "mf", "bitch", "bastard", "asshole", "cunt", "dickhead", "slut", "whore", "wanker", "prick", "faggot", "nigger", "nigga", "retard", "retarded",
  "madarchod", "maderchod", "madarchodh", "behenchod", "bhenchod", "behnchod", "bhosdike", "bhosdi", "bhosda", "bhosdika", "chutiya", "chutiye", "chutia", "gandu", "gaandu", "lund", "lauda", "lavda", "loda", "randi", "raand", "harami", "haramzada", "haramkhor", "kutti", "kamina", "kamine",
];
const MILD = ["idiot", "stupid", "useless", "fool", "moron", "dumb", "nonsense", "shit", "crap", "rubbish", "bakwas", "pagal", "bewakoof", "bewkoof", "kutta", "kutte", "saala", "saale", "worthless"];
// Threats are matched as short phrases on the normalised text.
const THREATS = [/\b(i|we) (will|ll|am going to|m going to|gonna) (kill|hurt|beat|find|destroy|rape)\b/, /\bkill (you|ur|your)\b/, /\bbomb\b.*\b(office|you|site)\b/, /\bmarunga\b/, /\bjaan se maar\b/, /\bbhar nikal ke maar/];

// Devanagari (Hindi script) stems: no word boundaries exist in the normalised text for this script, so these are matched as stems in the raw message.
const DEVANAGARI = ["मादरचोद", "बहनचोद", "भोसड", "चूतिय", "चुतिय", "गांडू", "गान्डू", "रंडी", "हरामी", "हरामज़ादे", "कमीन"];

const collapse = (w: string) => w.replace(/(.)\1+/g, "$1");
const SEVERE_SET = new Set(SEVERE.map(collapse));
const MILD_SET = new Set(MILD.map(collapse));

const LEET: Record<string, string> = { "0": "o", "1": "i", "3": "e", "4": "a", "5": "s", "7": "t", "@": "a", $: "s", "!": "i" };
// masked words such as f*ck, f**k, sh*t, b*tch, a**hole, c*nt, m*therf*cker
const MASKED: Array<[RegExp, string]> = [
  [/\bf[*#%@x.]+(?:ck|k)\w*/g, " fuck "],
  [/\bf[*#%@]+c\w*/g, " fuck "],
  [/\bs[*#%@]+it\b/g, " shit "],
  [/\bb[*#%@]+tch\b/g, " bitch "],
  [/\bc[*#%@]+nt\b/g, " cunt "],
  [/\ba[*#%@]+hole\b/g, " asshole "],
  [/\bm[*#%@]+d[a-z]*rch[*#%@a-z]*d\b/g, " madarchod "],
];

/** lower-case, join spaced-out letters, undo leet digits, unmask. Keeps a-z and spaces only. */
export function normalizeForAbuse(input: string): string {
  let t = input.toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "");
  for (const [re, word] of MASKED) t = t.replace(re, word);
  // "f u c k", "f.u.c.k", "f-u-c-k": 3+ single letters separated by spaces or punctuation become one word
  t = t.replace(/(?:^|[^a-z0-9])((?:[a-z][\s.\-_*]+){2,}[a-z])(?=$|[^a-z0-9])/g, (_m, run: string) => ` ${run.replace(/[\s.\-_*]+/g, "")} `);
  t = t.replace(/[0-9@$!]/g, (c) => LEET[c] ?? c);
  return t.replace(/[^a-z]+/g, " ").replace(/\s+/g, " ").trim();
}

export interface AbuseResult {
  level: AbuseLevel;
  /** the matched words (lower-case), for the moderation record */
  hits: string[];
}

export function checkAbuse(text: unknown): AbuseResult {
  if (typeof text !== "string" || text.length === 0) return { level: "none", hits: [] };
  const dev = DEVANAGARI.filter((w) => text.includes(w));
  if (dev.length) return { level: "severe", hits: dev };
  const norm = normalizeForAbuse(text);
  if (!norm) return { level: "none", hits: [] };
  for (const re of THREATS) {
    const m = re.exec(norm);
    if (m) return { level: "threat", hits: [m[0]] };
  }
  const severe: string[] = [];
  const mild: string[] = [];
  for (const tok of norm.split(" ")) {
    const c = collapse(tok);
    if (SEVERE_SET.has(c)) severe.push(tok);
    else if (MILD_SET.has(c)) mild.push(tok);
  }
  if (severe.length) return { level: "severe", hits: [...new Set(severe)] };
  if (mild.length) return { level: "mild", hits: [...new Set(mild)] };
  return { level: "none", hits: [] };
}

/** Strikes allowed before the chat is closed: warning, final warning, then the lock on the third. A threat locks at once. */
export const STRIKES_TO_LOCK = 3;

export type AbuseAction = { action: "warn"; strikes: number; text: string } | { action: "final"; strikes: number; text: string } | { action: "lock"; strikes: number; text: string };

export const WARNING_TEXT =
  "Please keep our conversation respectful. This chat is monitored, and abusive language can lead to this chat being closed. I'm happy to keep helping you.";
export const FINAL_TEXT =
  "This is a final warning. This chat is monitored. If abusive language continues, this chat will be closed.";
export const LOCK_TEXT =
  `This chat has been closed because of abusive language, and our team has been informed. If you believe this is a mistake, please write to ${SUPPORT_EMAIL}.`;
export const LOCKED_REPLY = `This chat is closed. If you believe this is a mistake, please write to ${SUPPORT_EMAIL}.`;

/** What to do after a message that earned a strike, given the NEW total of strikes. */
export function actionFor(strikes: number, level: AbuseLevel): AbuseAction {
  if (level === "threat" || strikes >= STRIKES_TO_LOCK) return { action: "lock", strikes, text: LOCK_TEXT };
  if (strikes === STRIKES_TO_LOCK - 1) return { action: "final", strikes, text: FINAL_TEXT };
  return { action: "warn", strikes, text: WARNING_TEXT };
}
