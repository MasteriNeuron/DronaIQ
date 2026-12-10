/**
 * Email checks shared by every DronaIQ form and Eklavya, in the browser and on the server.
 *
 * What a format check cannot catch, these rules try to: a mistyped provider (gmial.com), a throwaway inbox
 * (mailinator.com), a placeholder (test@, abc@) or a keyboard mash (fdghh@, asdfg@). The server then confirms that
 * the domain can receive mail at all (see email-domain.server.ts): well-known providers pass straight through, a
 * school's own domain (principal@dpsagra.edu.in) passes when it has mail servers.
 */

export type EmailCheck =
  | { ok: true; value: string; domain: string; known: boolean }
  | { ok: false; error: string; suggestion?: string };

/** Personal-mail providers used in India and the Gulf. Mail to these needs no further domain check. */
export const KNOWN_PROVIDERS: ReadonlySet<string> = new Set([
  "gmail.com", "googlemail.com",
  "yahoo.com", "yahoo.co.in", "yahoo.in", "ymail.com", "rocketmail.com",
  "outlook.com", "outlook.in", "hotmail.com", "hotmail.co.in", "live.com", "live.in", "msn.com",
  "rediffmail.com", "rediff.com",
  "icloud.com", "me.com", "mac.com",
  "zoho.com", "zohomail.com", "zohomail.in",
  "proton.me", "protonmail.com", "pm.me",
  "aol.com", "gmx.com", "gmx.net", "mail.com", "yandex.com", "yandex.ru",
  "fastmail.com", "tutanota.com", "tuta.io", "hey.com",
  "sify.com", "vsnl.net", "vsnl.com", "bsnl.in", "airtelmail.in", "indiatimes.com",
]);

/** Throwaway-inbox services: nobody reads them, so a lead or account using one is refused. */
const DISPOSABLE: ReadonlySet<string> = new Set([
  "mailinator.com", "guerrillamail.com", "guerrillamail.net", "sharklasers.com", "grr.la", "10minutemail.com", "10minutemail.net",
  "tempmail.com", "temp-mail.org", "temp-mail.io", "tempmailo.com", "tempail.com", "tempr.email", "throwawaymail.com",
  "yopmail.com", "yopmail.net", "getnada.com", "nada.email", "trashmail.com", "trashmail.de", "dispostable.com",
  "maildrop.cc", "mailnesia.com", "mintemail.com", "mohmal.com", "emailondeck.com", "fakeinbox.com", "fakemail.net",
  "spamgourmet.com", "mytemp.email", "moakt.com", "burnermail.io", "inboxkitten.com", "mailcatch.com", "spam4.me",
  "1secmail.com", "1secmail.net", "1secmail.org", "emailfake.com", "byom.de", "dropmail.me", "tmpmail.org", "tmpmail.net",
  "mail.tm", "mailpoof.com", "linshiyouxiang.net", "33mail.com", "anonaddy.me", "discard.email", "mailsac.com",
]);

/** Domains that are reserved for examples and never receive real mail. */
const RESERVED = /(^|\.)(example\.(com|org|net)|test|invalid|localhost|local)$/;

/** Common slips of the finger, mapped to the provider the person meant. */
const TYPOS: Readonly<Record<string, string>> = {
  "gmial.com": "gmail.com", "gamil.com": "gmail.com", "gmai.com": "gmail.com", "gmil.com": "gmail.com", "gmal.com": "gmail.com",
  "gmail.co": "gmail.com", "gmail.con": "gmail.com", "gmail.cm": "gmail.com", "gmail.om": "gmail.com", "gmail.in": "gmail.com",
  "gmaill.com": "gmail.com", "gmailcom": "gmail.com", "gnail.com": "gmail.com", "gmali.com": "gmail.com", "gmsil.com": "gmail.com",
  "yaho.com": "yahoo.com", "yahooo.com": "yahoo.com", "yahoo.co": "yahoo.com", "yahoo.con": "yahoo.com", "yhoo.com": "yahoo.com", "yahoo.co.on": "yahoo.co.in",
  "hotmial.com": "hotmail.com", "hotmal.com": "hotmail.com", "hotmail.co": "hotmail.com", "hotmai.com": "hotmail.com",
  "outlok.com": "outlook.com", "outllok.com": "outlook.com", "outlook.co": "outlook.com", "outloo.com": "outlook.com",
  "rediffmail.co": "rediffmail.com", "redifmail.com": "rediffmail.com", "rediffmal.com": "rediffmail.com", "reddifmail.com": "rediffmail.com",
  "icloud.co": "icloud.com", "iclod.com": "icloud.com", "icoud.com": "icloud.com",
};

/** Placeholder words people type when they do not want to give a real address. */
const PLACEHOLDER_LOCAL = new Set([
  "test", "testing", "tester", "abc", "abcd", "abcde", "xyz", "xxx", "aaa", "asd", "asdf", "qwe", "qwerty", "sample", "example",
  "demo", "fake", "dummy", "none", "na", "nil", "null", "noreply", "no-reply", "donotreply", "user", "email", "mail", "name", "admin123",
]);

const KEYBOARD_ROWS = ["qwertyuiop", "asdfghjkl", "zxcvbnm"];

/** True for a keyboard mash: five or more letters all from one keyboard row, with no digit or separator (fdghh, asdfgh, qwerty). */
export function looksLikeKeyboardMash(s: string): boolean {
  const t = s.toLowerCase();
  if (t.length < 5 || !/^[a-z]+$/.test(t)) return false;
  return KEYBOARD_ROWS.some((row) => [...t].every((ch) => row.includes(ch)));
}

/** Same character over and over (aaaaa, 11111) or a run with almost no variety (ababab). */
function lowVariety(s: string): boolean {
  const t = s.replace(/[^a-z0-9]/gi, "").toLowerCase();
  return t.length >= 4 && new Set(t).size <= 2;
}

const FORMAT = /^[a-z0-9](?:[a-z0-9._%+-]{0,62}[a-z0-9_%+-])?@(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,24}$/;

export function checkEmail(raw: unknown): EmailCheck {
  const s = typeof raw === "string" ? raw.replace(/[\u0000-\u001f\u007f\s]/g, "").toLowerCase() : "";
  if (!s) return { ok: false, error: "Enter your email address." };
  if (s.length > 254 || !FORMAT.test(s) || s.includes("..")) return { ok: false, error: "That isn't a valid email address. It should look like name@gmail.com." };
  const at = s.lastIndexOf("@");
  const local = s.slice(0, at), domain = s.slice(at + 1);
  const typo = TYPOS[domain];
  if (typo) return { ok: false, error: `Did you mean ${local}@${typo}?`, suggestion: `${local}@${typo}` };
  if (RESERVED.test(domain)) return { ok: false, error: "That is an example address. Enter the email you actually use." };
  if (DISPOSABLE.has(domain) || [...DISPOSABLE].some((d) => domain.endsWith(`.${d}`))) return { ok: false, error: "Temporary inboxes can't be used. Enter your regular email address." };
  const bare = local.split("+")[0] ?? local;
  if (PLACEHOLDER_LOCAL.has(bare) || looksLikeKeyboardMash(bare) || lowVariety(bare)) return { ok: false, error: "That doesn't look like a real email address. Enter the one you check." };
  return { ok: true, value: s, domain, known: KNOWN_PROVIDERS.has(domain) };
}
