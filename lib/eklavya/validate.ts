import { LIMITS } from "./config";

/** Pure input checks for Eklavya. Nothing here trusts the browser: every field is re-read, trimmed, length-capped and re-validated on the server. */
export type Checked<T> = { ok: true; value: T } | { ok: false; error: string };

const CONTROL = new RegExp("[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F\u200B-\u200F\u2028-\u202E\u2066-\u2069]", "g");

export function cleanName(v: unknown): Checked<string> {
  const s = typeof v === "string" ? v.replace(CONTROL, "").replace(/\s+/g, " ").trim() : "";
  if (s.length < 2 || s.length > 60) return { ok: false, error: "Please enter your full name (2 to 60 letters)." };
  if (!/^[\p{L}][\p{L}\p{M} .'-]*$/u.test(s)) return { ok: false, error: "Use letters only in your name." };
  return { ok: true, value: s };
}

export function cleanEmail(v: unknown): Checked<string> {
  const s = typeof v === "string" ? v.replace(CONTROL, "").trim().toLowerCase() : "";
  if (s.length < 5 || s.length > 254 || !/^[a-z0-9._%+-]{1,64}@[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,24}$/.test(s) || s.includes("..")) return { ok: false, error: "Please enter a valid email address." };
  return { ok: true, value: s };
}

/** An Indian mobile number: 10 digits starting 6 to 9, with or without +91, 91 or 0. Stored as +91XXXXXXXXXX. */
export function cleanPhone(v: unknown): Checked<string> {
  const raw = typeof v === "string" ? v.replace(/[\s()-]/g, "") : "";
  const m = /^(?:\+91|91|0)?([6-9]\d{9})$/.exec(raw);
  if (!m) return { ok: false, error: "Please enter a valid 10-digit Indian mobile number." };
  return { ok: true, value: `+91${m[1]}` };
}

/**
 * A chat message. The two-bracket and angle-bracket markers Eklavya uses internally are removed, so a visitor can never type a fake "ticket" instruction that the
 * server would later mistake for the assistant's own.
 */
export function cleanMessage(v: unknown, max: number = LIMITS.message): Checked<string> {
  if (typeof v !== "string") return { ok: false, error: "Write a message first." };
  const s = v.replace(CONTROL, "").replace(/\[\[|\]\]|<<|>>/g, " ").replace(/\r\n?/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
  if (!s) return { ok: false, error: "Write a message first." };
  if (s.length > max) return { ok: false, error: `Please keep it under ${max} characters.` };
  return { ok: true, value: s };
}

export function cleanText(v: unknown, min: number, max: number, what: string): Checked<string> {
  const s = typeof v === "string" ? v.replace(CONTROL, "").replace(/\[\[|\]\]/g, " ").replace(/\r\n?/g, "\n").replace(/\n{3,}/g, "\n\n").trim() : "";
  if (s.length < min) return { ok: false, error: `Please add a little more detail to the ${what}.` };
  if (s.length > max) return { ok: false, error: `The ${what} is too long (at most ${max} characters).` };
  return { ok: true, value: s };
}

export const firstName = (full: string) => full.split(" ")[0] || full;

export function maskEmail(email: string): string {
  const [u, d] = email.split("@");
  if (!u || !d) return "";
  return `${u.slice(0, 2)}${"*".repeat(Math.max(1, Math.min(6, u.length - 2)))}@${d}`;
}

export function maskPhone(phone: string): string {
  return phone.length >= 4 ? `${phone.slice(0, 3)}******${phone.slice(-2)}` : "";
}

/** Telegram messages use HTML parse mode: every visitor-supplied value is escaped so it can never add markup or a link. */
export function escapeHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

/** Same-origin check for a state-changing request: a browser always sends Origin on a cross-site POST, and it must name this site. */
export function sameOrigin(origin: string | null, host: string | null): boolean {
  if (!origin) return true; // non-browser callers carry no Origin; the session cookie is still required
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

/**
 * Plain-text to safe pieces for display. Eklavya's replies may contain **bold**, "- " bullet lines and [label](/site-path) links. Nothing is ever rendered as
 * HTML: the output is a list of typed pieces that React renders as text and elements, so there is no way to inject markup, and a link is kept only when it
 * points inside this site.
 */
export type Piece = { t: "text"; v: string } | { t: "bold"; v: string } | { t: "link"; v: string; href: string };
export type Block = { kind: "p"; pieces: Piece[] } | { kind: "li"; pieces: Piece[] };

const SAFE_HREF = /^\/(?!\/)[A-Za-z0-9\-._~/%?=&#]*$/;

export function parseInline(line: string): Piece[] {
  const out: Piece[] = [];
  const re = /\*\*([^*\n]{1,200})\*\*|\[([^\]\n]{1,80})\]\((\/[^)\s]{0,200})\)/g;
  let last = 0;
  for (let m = re.exec(line); m; m = re.exec(line)) {
    if (m.index > last) out.push({ t: "text", v: line.slice(last, m.index) });
    if (m[1] !== undefined) out.push({ t: "bold", v: m[1] });
    else if (SAFE_HREF.test(m[3]!)) out.push({ t: "link", v: m[2]!, href: m[3]! });
    else out.push({ t: "text", v: m[2]! });
    last = m.index + m[0].length;
  }
  if (last < line.length) out.push({ t: "text", v: line.slice(last) });
  return out;
}

export function parseBlocks(text: string): Block[] {
  return text
    .split("\n")
    .map((l) => l.trimEnd())
    .filter((l, i, a) => l !== "" || (i > 0 && a[i - 1] !== ""))
    .map((l): Block | null => {
      if (l === "") return null;
      const li = /^\s*(?:[-*•]|\d+[.)])\s+(.*)$/.exec(l);
      return li ? { kind: "li", pieces: parseInline(li[1]!) } : { kind: "p", pieces: parseInline(l) };
    })
    .filter((b): b is Block => b !== null);
}
