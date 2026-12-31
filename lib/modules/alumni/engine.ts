/** Alumni directory: profile checks, social link cleaning and what a school may show. Pure functions. */
export type LinkResult = { ok: true; url: string | null } | { ok: false; reason: string };

const handle = (raw: string) => raw.trim().replace(/^@/, "");
const SAFE_HANDLE = /^[A-Za-z0-9._-]{2,100}$/;

function asUrl(raw: string): URL | null {
  try { return new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`); } catch { return null; }
}

/** Accepts a handle ("riya-sharma") or a linkedin.com/in/... link. Always returns the clean https form. */
export function normalizeLinkedIn(raw: string | null | undefined): LinkResult {
  const s = (raw ?? "").trim();
  if (!s) return { ok: true, url: null };
  if (!/[/.]/.test(s)) return SAFE_HANDLE.test(handle(s)) ? { ok: true, url: `https://www.linkedin.com/in/${handle(s)}` } : { ok: false, reason: "That LinkedIn handle looks wrong" };
  const u = asUrl(s);
  if (!u || !/(^|\.)linkedin\.com$/i.test(u.hostname)) return { ok: false, reason: "Use a linkedin.com/in/ link" };
  const m = /^\/(in|pub)\/([^/]+)/.exec(u.pathname);
  return m && SAFE_HANDLE.test(m[2]!) ? { ok: true, url: `https://www.linkedin.com/in/${m[2]}` } : { ok: false, reason: "Use your personal profile link (linkedin.com/in/...)" };
}

export function normalizeInstagram(raw: string | null | undefined): LinkResult {
  const s = (raw ?? "").trim();
  if (!s) return { ok: true, url: null };
  if (!/[/.]/.test(s) || s.startsWith("@")) return SAFE_HANDLE.test(handle(s)) ? { ok: true, url: `https://www.instagram.com/${handle(s)}/` } : { ok: false, reason: "That Instagram handle looks wrong" };
  const u = asUrl(s);
  if (!u || !/(^|\.)instagram\.com$/i.test(u.hostname)) return { ok: false, reason: "Use an instagram.com link or just your @handle" };
  const first = u.pathname.split("/").filter(Boolean)[0];
  return first && SAFE_HANDLE.test(first) ? { ok: true, url: `https://www.instagram.com/${first}/` } : { ok: false, reason: "That Instagram link does not point to a profile" };
}

/** Google Scholar profiles are scholar.google.com/citations?user=ID. */
export function normalizeScholar(raw: string | null | undefined): LinkResult {
  const s = (raw ?? "").trim();
  if (!s) return { ok: true, url: null };
  const u = asUrl(s);
  const id = u?.searchParams.get("user");
  if (!u || u.hostname !== "scholar.google.com" || !id || !/^[A-Za-z0-9_-]{8,20}$/.test(id)) return { ok: false, reason: "Use your scholar.google.com/citations?user=... link" };
  return { ok: true, url: `https://scholar.google.com/citations?user=${id}` };
}

export function normalizeWebsite(raw: string | null | undefined): LinkResult {
  const s = (raw ?? "").trim();
  if (!s) return { ok: true, url: null };
  const u = asUrl(s);
  if (!u || !u.hostname.includes(".") || !/^https?:$/.test(u.protocol)) return { ok: false, reason: "Enter a website address like example.com" };
  return { ok: true, url: u.origin + (u.pathname === "/" ? "" : u.pathname) };
}

export const OCCUPATIONS = ["student", "employed", "self_employed", "entrepreneur", "civil_services", "defence", "research_academia", "homemaker", "seeking", "other"] as const;
export type Occupation = (typeof OCCUPATIONS)[number];

export interface AlumniProfileLike {
  full_name: string; passing_year?: number | null; last_class?: string | null; city?: string | null; country?: string | null;
  occupation?: Occupation | null; organisation?: string | null; designation?: string | null; field_or_course?: string | null; institution?: string | null;
  achievements?: string | null; photo_key?: string | null; linkedin_url?: string | null; instagram_url?: string | null; scholar_url?: string | null; website_url?: string | null;
}

/** 0 to 100, for the nudge "your profile is 60% complete". */
export function profileCompleteness(p: AlumniProfileLike): number {
  const parts: [boolean, number][] = [
    [!!p.full_name, 10], [!!p.passing_year, 10], [!!p.city || !!p.country, 10], [!!p.occupation, 10],
    [!!p.organisation || !!p.institution, 15], [!!p.designation || !!p.field_or_course, 10], [!!p.achievements, 10], [!!p.photo_key, 5],
    [!!(p.linkedin_url || p.instagram_url || p.scholar_url || p.website_url), 20],
  ];
  return parts.reduce((n, [ok, w]) => n + (ok ? w : 0), 0);
}

export function validPassingYear(y: number, now = new Date()): boolean {
  return Number.isInteger(y) && y >= 1950 && y <= now.getUTCFullYear() + 1;
}

/** Only alumni who agreed show in the shared directory, and phone/email are never part of it. */
export function directoryView<T extends AlumniProfileLike & { directory_consent: boolean; status: string; show_graduation?: boolean | null; show_employment?: boolean | null; show_city?: boolean | null }>(rows: T[]) {
  // Module 33 added per-field choices. A row without them (older data) keeps the previous behaviour; a field the person switched off is never shown.
  const on = (flag: boolean | null | undefined) => flag !== false;
  return rows
    .filter((r) => r.directory_consent && r.status === "verified")
    .map((r) => ({
      full_name: r.full_name, passing_year: on(r.show_graduation) ? (r.passing_year ?? null) : null, city: on(r.show_city) ? (r.city ?? null) : null, country: on(r.show_city) ? (r.country ?? null) : null,
      occupation: on(r.show_employment) ? (r.occupation ?? null) : null, organisation: on(r.show_employment) ? (r.organisation ?? null) : null, designation: on(r.show_employment) ? (r.designation ?? null) : null,
      institution: r.institution ?? null, field_or_course: r.field_or_course ?? null,
      achievements: r.achievements ?? null, linkedin_url: r.linkedin_url ?? null, instagram_url: r.instagram_url ?? null, scholar_url: r.scholar_url ?? null, website_url: r.website_url ?? null,
    }));
}
