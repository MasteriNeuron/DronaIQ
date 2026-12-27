/**
 * Campus credentials: the one code printed on ID cards and admit cards, readable by a USB barcode scanner,
 * a punch machine or a phone camera. Pure functions, no I/O.
 *
 * Code shape: <kind letter><7-digit serial><check char>, e.g. S0000123K. Uppercase letters and digits only, so
 * the same string works as Code 128 (scanners, punch machines) and inside a QR (phones).
 */
import { istToday } from "@/lib/admin/format";
export const CREDENTIAL_KINDS = ["student", "staff", "guardian", "visitor", "admit_card"] as const;
export type CredentialKind = (typeof CREDENTIAL_KINDS)[number];

const KIND_LETTER: Record<CredentialKind, string> = { student: "S", staff: "T", guardian: "G", visitor: "V", admit_card: "A" };
const LETTER_KIND = Object.fromEntries(Object.entries(KIND_LETTER).map(([k, v]) => [v, k])) as Record<string, CredentialKind>;
const ALPHABET = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ";
const SERIAL_DIGITS = 7;
export const MAX_SERIAL = 10 ** SERIAL_DIGITS - 1;

/** Weighted mod-36 check character. Catches any single mistyped character and most swaps of neighbours. */
export function checkChar(body: string): string {
  let sum = 0;
  for (let i = 0; i < body.length; i++) {
    const v = ALPHABET.indexOf(body[i]!);
    if (v < 0) throw new Error("credential body must be A-Z or 0-9");
    sum += v * (i + 1) * 7 + v;
  }
  return ALPHABET[sum % 36]!;
}

export function formatCredentialCode(kind: CredentialKind, serial: number): string {
  if (!Number.isInteger(serial) || serial < 1 || serial > MAX_SERIAL) throw new Error("serial out of range");
  const body = `${KIND_LETTER[kind]}${String(serial).padStart(SERIAL_DIGITS, "0")}`;
  return body + checkChar(body);
}

export type ParsedCredential = { ok: true; kind: CredentialKind; serial: number; code: string } | { ok: false; reason: "empty" | "bad_format" | "bad_check" };

/** Accepts what scanners really send: stray CR/LF/tab, lower case, and a leading "DQ:" or a verify URL. */
export function parseCredentialCode(raw: string | null | undefined): ParsedCredential {
  if (!raw) return { ok: false, reason: "empty" };
  let s = raw.trim();
  const fromUrl = /\/v\/([A-Za-z0-9]{9})\/?(?:[?#].*)?$/.exec(s);
  if (fromUrl) s = fromUrl[1]!;
  s = s.replace(/^DQ[:\-]/i, "").replace(/[\r\n\t ]/g, "").toUpperCase();
  if (!s) return { ok: false, reason: "empty" };
  if (!/^[STGVA]\d{7}[0-9A-Z]$/.test(s)) return { ok: false, reason: "bad_format" };
  if (checkChar(s.slice(0, 8)) !== s[8]) return { ok: false, reason: "bad_check" };
  return { ok: true, kind: LETTER_KIND[s[0]!]!, serial: Number(s.slice(1, 8)), code: s };
}

/** What the QR holds: a public verify page. Opening it with any phone camera shows the card status, with no login. */
export function credentialVerifyUrl(origin: string, code: string): string {
  return `${origin.replace(/\/+$/, "")}/v/${code}`;
}

export type CredentialStatus = "active" | "revoked" | "lost" | "expired";
export type ScanVerdict = "valid" | "expired" | "revoked" | "lost" | "not_yet_valid" | "unknown";

export interface CredentialLike { status: CredentialStatus; valid_from: string | null; valid_to: string | null }

/** Decides what the gate screen shows. The server always uses its own clock. */
export function classifyScan(cred: CredentialLike | null, now: Date): ScanVerdict {
  if (!cred) return "unknown";
  if (cred.status === "revoked") return "revoked";
  if (cred.status === "lost") return "lost";
  const t = now.getTime();
  if (cred.valid_from && t < Date.parse(cred.valid_from)) return "not_yet_valid";
  if (cred.status === "expired" || (cred.valid_to && t > Date.parse(cred.valid_to) + 86_400_000 - 1)) return "expired";
  return "valid";
}

/** An offline gate may replay a scan it saved earlier. Its clock is believed only within the last day and never in the future; otherwise the server clock wins. */
export const MAX_OFFLINE_AGE_MS = 24 * 3600_000;
export function pickScanTime(clientTime: string | null | undefined, now: Date): Date {
  const t = clientTime ? Date.parse(clientTime) : NaN;
  if (!Number.isFinite(t)) return now;
  return t > now.getTime() + 60_000 || t < now.getTime() - MAX_OFFLINE_AGE_MS ? now : new Date(Math.min(t, now.getTime()));
}

export type ScanDirection = "in" | "out";
export const DUPLICATE_WINDOW_SECONDS = 60;

/**
 * A punch machine or a nervous child scans twice. Within the window the second scan is a duplicate and writes nothing;
 * after it the direction flips (in, then out, then in).
 */
export function nextScan(last: { at: string; direction: ScanDirection } | null, now: Date): { duplicate: boolean; direction: ScanDirection } {
  if (!last) return { duplicate: false, direction: "in" };
  const gap = (now.getTime() - Date.parse(last.at)) / 1000;
  if (gap >= 0 && gap < DUPLICATE_WINDOW_SECONDS) return { duplicate: true, direction: last.direction };
  const sameDay = istToday(Date.parse(last.at)) === istToday(now.getTime());
  return { duplicate: false, direction: sameDay && last.direction === "in" ? "out" : "in" };
}

/** Public verify page may show only this much (DPDP minimisation): no phone, address, date of birth or ID numbers. */
export function publicVerifyFields<T extends { name: string; class_label?: string | null; role_label?: string | null; photo_key?: string | null }>(p: T) {
  return { name: p.name, class_label: p.class_label ?? null, role_label: p.role_label ?? null, has_photo: Boolean(p.photo_key) };
}
