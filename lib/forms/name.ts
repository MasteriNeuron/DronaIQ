import { looksLikeKeyboardMash } from "./email";

/** Person and school names: letters (any script, so Hindi names work), with the punctuation real names use. */
export type NameCheck = { ok: true; value: string } | { ok: false; error: string };

const tidy = (v: unknown) => (typeof v === "string" ? v.replace(/[\u0000-\u001f\u007f<>]/g, "").replace(/\s+/g, " ").trim() : "");
const PLACEHOLDERS = new Set(["test", "testing", "abc", "abcd", "xyz", "xxx", "asdf", "qwerty", "na", "n/a", "none", "null", "name", "user", "demo", "sample", "dummy", "fake", "no name"]);

function gibberish(s: string): boolean {
  const words = s.toLowerCase().split(" ");
  if (PLACEHOLDERS.has(s.toLowerCase())) return true;
  if (words.every((w) => looksLikeKeyboardMash(w) || (w.length >= 3 && new Set(w).size === 1))) return true;
  return false;
}

export function checkPersonName(v: unknown): NameCheck {
  const s = tidy(v);
  if (s.length < 2) return { ok: false, error: "Enter your name." };
  if (s.length > 80) return { ok: false, error: "That name is too long." };
  if (!/^[\p{L}\p{M}][\p{L}\p{M} .'-]*$/u.test(s)) return { ok: false, error: "A name can have letters, spaces, dots, hyphens and apostrophes only." };
  if (gibberish(s)) return { ok: false, error: "Enter your real name." };
  return { ok: true, value: s };
}

export function checkSchoolName(v: unknown, { optional = false } = {}): NameCheck {
  const s = tidy(v);
  if (!s && optional) return { ok: true, value: "" };
  if (s.length < 3) return { ok: false, error: "Enter the school's full name." };
  if (s.length > 120) return { ok: false, error: "That name is too long." };
  if (!/\p{L}{2}/u.test(s)) return { ok: false, error: "Enter the school's name in words." };
  if (!/^[\p{L}\p{M}\p{N} .,'&()/-]+$/u.test(s)) return { ok: false, error: "Remove the special characters from the school name." };
  if (gibberish(s)) return { ok: false, error: "Enter the school's real name." };
  return { ok: true, value: s };
}
