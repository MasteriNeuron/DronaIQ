/**
 * Google Classroom, the free way: each class and subject keeps its Classroom link and parents and students open it from their portal.
 * Nothing is synced yet, so no Google sign-in review is needed. Pure functions.
 */
export type ClassroomLinkResult = { ok: true; url: string; kind: "classroom" | "meet" | "drive" | "forms" } | { ok: false; reason: string };

const ALLOWED: Record<string, "classroom" | "meet" | "drive" | "forms"> = {
  "classroom.google.com": "classroom",
  "meet.google.com": "meet",
  "drive.google.com": "drive",
  "docs.google.com": "drive",
  "forms.gle": "forms",
  "forms.google.com": "forms",
};

export function normalizeClassroomLink(raw: string): ClassroomLinkResult {
  const s = raw.trim();
  if (!s) return { ok: false, reason: "Paste the link" };
  let u: URL;
  try { u = new URL(/^https?:\/\//i.test(s) ? s : `https://${s}`); } catch { return { ok: false, reason: "That is not a link" }; }
  if (u.protocol !== "https:") return { ok: false, reason: "Only https links are allowed" };
  const kind = ALLOWED[u.hostname.toLowerCase()];
  if (!kind) return { ok: false, reason: "Only Google Classroom, Meet, Drive and Forms links are allowed" };
  if (u.username || u.password) return { ok: false, reason: "Remove the user name from the link" };
  u.hash = "";
  return { ok: true, url: u.toString(), kind };
}
