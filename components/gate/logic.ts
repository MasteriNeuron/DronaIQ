/** Pure helpers for the gate scan screen. No browser or server APIs, so they are unit tested. */

import { classText } from "@/lib/text/classLabel";

export type Tone = "good" | "warn" | "bad" | "none" | "info";
export interface ScanReply {
  verdict: "valid" | "expired" | "revoked" | "lost" | "not_yet_valid" | "unknown";
  duplicate: boolean;
  direction: "in" | "out" | null;
  subject: { name: string; class_label: string | null; role_label: string | null } | null;
}
export interface ResultView { tone: Tone; icon: string; en: string; hi: string; name: string | null; detail: string | null; direction: { en: string; hi: string } | null }

const CODE = /[STGVA][0-9]{7}[0-9A-Z]/;
/** A scanner types the code; a phone camera reads the QR, which is a link ending in /v/<code>. Either way only the code is sent on. */
export function extractCode(raw: string): string {
  const s = raw.trim();
  const m = /\/v\/([0-9A-Za-z]{9})(?:[/?#]|$)/.exec(s);
  if (m) return m[1]!.toUpperCase();
  const bare = s.toUpperCase().replace(/\s+/g, "");
  return CODE.test(bare) && bare.length === 9 ? bare : bare.slice(0, 40);
}

const BASE: Record<string, Omit<ResultView, "name" | "detail" | "direction">> = {
  valid: { tone: "good", icon: "✓", en: "VALID", hi: "मान्य" },
  expired: { tone: "warn", icon: "!", en: "EXPIRED", hi: "अवधि समाप्त" },
  not_yet_valid: { tone: "warn", icon: "!", en: "NOT YET VALID", hi: "अभी मान्य नहीं" },
  revoked: { tone: "bad", icon: "✕", en: "NOT VALID", hi: "अमान्य" },
  lost: { tone: "bad", icon: "✕", en: "REPORTED LOST", hi: "खोया हुआ कार्ड" },
  unknown: { tone: "none", icon: "?", en: "NOT FOUND", hi: "कार्ड नहीं मिला" },
};
export const DIRECTION = { in: { en: "IN", hi: "अंदर" }, out: { en: "OUT", hi: "बाहर" } } as const;

/** What the big result panel shows. A repeat scan is neutral blue-grey, never green, so a card cannot "pass" twice by accident. */
export function viewFor(r: ScanReply, secondsAgo: number | null = null): ResultView {
  const who = r.subject ? { name: r.subject.name, detail: [r.subject.role_label, r.subject.class_label ? `${classText(r.subject.class_label)}` : null].filter(Boolean).join(" · ") || null } : { name: null, detail: null };
  if (r.verdict === "valid" && r.duplicate) {
    return { tone: "info", icon: "↺", en: "ALREADY SCANNED", hi: "पहले ही स्कैन हुआ", ...who, detail: secondsAgo !== null ? `${secondsAgo}s ago · ${secondsAgo} सेकंड पहले` : who.detail, direction: null };
  }
  const base = BASE[r.verdict] ?? BASE.unknown!;
  return { ...base, ...who, direction: r.verdict === "valid" && r.direction ? DIRECTION[r.direction] : null };
}
export const savedOfflineView = (): ResultView => ({ tone: "warn", icon: "…", en: "SAVED OFFLINE", hi: "ऑफ़लाइन सहेजा गया", name: null, detail: "Not checked yet. It will be checked when the network returns. · नेटवर्क आने पर जाँच होगी।", direction: null });

/** Short tones: a rising beep for valid, a low double buzz for anything the guard must look at. */
export const SOUND: Record<Tone, number[]> = { good: [880], info: [440], warn: [330, 330], bad: [180, 180, 180], none: [260, 260] };
export const VIBRATE: Record<Tone, number[]> = { good: [60], info: [40], warn: [120, 60, 120], bad: [250, 80, 250, 80, 250], none: [150, 60, 150] };

export interface QueuedScan { code: string; source: "usb_scanner" | "gate_app" | "phone_camera"; at: string }
export const QUEUE_MAX = 300;
/** Oldest first, capped so a day offline cannot fill the phone. */
export const enqueue = (q: QueuedScan[], item: QueuedScan): QueuedScan[] => [...q, item].slice(-QUEUE_MAX);
/** Reads a saved queue back safely; anything malformed is dropped rather than trusted. */
export function parseQueue(raw: string | null): QueuedScan[] {
  try {
    const v = JSON.parse(raw ?? "[]") as unknown;
    if (!Array.isArray(v)) return [];
    return v.filter((x): x is QueuedScan => !!x && typeof x === "object" && typeof (x as QueuedScan).code === "string" && typeof (x as QueuedScan).at === "string" && ["usb_scanner", "gate_app", "phone_camera"].includes((x as QueuedScan).source)).slice(-QUEUE_MAX);
  } catch { return []; }
}

/** A keyboard-wedge scanner types a whole code in a burst; a person typing is far slower. */
export function sourceFor(codeLength: number, typingMs: number): "usb_scanner" | "gate_app" {
  return codeLength >= 6 && typingMs >= 0 && typingMs / codeLength <= 60 ? "usb_scanner" : "gate_app";
}
