import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { CARD_THEMES, DEFAULT_CARD_THEME, type AdmitCardData, type AdmitRow, type CardBrand, type CardRole, type CardTheme, type IdCardData } from "@/components/cards/types";
import { code128Svg, verifyQrSvg } from "./render";
import { credentialVerifyUrl } from "./engine";

type Row = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/** "2027-03-31" -> "31 Mar 2027". Dates are plain calendar days, so no time zone maths. */
export function longDate(iso: string | null | undefined): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso ?? "");
  return m ? `${Number(m[3])} ${MONTHS[Number(m[2]) - 1]} ${m[1]}` : null;
}
/** "2027-03-05" -> "Fri 5 Mar". */
export function examDay(iso: string | null | undefined): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso ?? "");
  if (!m) return "To be announced";
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return `${DAYS[d.getUTCDay()]} ${Number(m[3])} ${MONTHS[Number(m[2]) - 1]}`;
}
/** "10:00:00" + 150 min -> "10:00 – 12:30". Without a start time the paper shows "To be announced". */
export function examTime(start: string | null | undefined, minutes: number | null | undefined): string {
  const m = /^(\d{1,2}):(\d{2})/.exec(start ?? "");
  if (!m) return "To be announced";
  const from = Number(m[1]) * 60 + Number(m[2]);
  const hhmm = (t: number) => `${String(Math.floor(t / 60) % 24).padStart(2, "0")}:${String(t % 60).padStart(2, "0")}`;
  return minutes ? `${hhmm(from)} – ${hhmm(from + minutes)}` : hhmm(from);
}

/**
 * The school's name, address and colour theme for a card. The theme is the school's choice in `brand_config.cards.theme`; failing that
 * it follows the website theme, and failing that the default. Only the fixed theme names are accepted (no free colours), because the
 * page's CSP blocks inline styles and a fixed set always prints with good contrast.
 */
export function cardBrandFor(t: { name: string; brandConfig: Record<string, unknown> | null; themeId?: string | null; logoUrl?: string | null }): CardBrand {
  const cfg = (t.brandConfig ?? {}) as Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
  const contact = (cfg.contact ?? {}) as Record<string, string | undefined>;
  const cards = (cfg.cards ?? {}) as Record<string, string | undefined>;
  const pick = (v: string | null | undefined): CardTheme | null => (CARD_THEMES as readonly string[]).includes(v ?? "") ? (v as CardTheme) : null;
  return {
    schoolName: t.name,
    schoolNameLocal: typeof cards.name_local === "string" && cards.name_local.trim() ? cards.name_local.trim().slice(0, 80) : null,
    address: contact.address ?? null,
    phone: contact.phone ?? null,
    logoUrl: t.logoUrl ?? null,
    theme: pick(cards.theme) ?? pick(t.themeId) ?? DEFAULT_CARD_THEME,
  };
}

/** The school logo key saved by the cards desk. Only an image this school uploaded as private counts; anything else is ignored. */
export function logoKeyFor(tenantId: string, brandConfig: Record<string, unknown> | null): string | null {
  const key = ((brandConfig ?? {}) as { cards?: { logo_key?: unknown } }).cards?.logo_key;
  return typeof key === "string" && new RegExp(`^tenants/${tenantId}/private/[0-9a-f-]{36}\\.(jpg|png|webp)$`, "i").test(key) ? key : null;
}

export const roleForStaff = (designation: string | null | undefined): CardRole => (/teacher|lecturer|tgt|pgt|prt|faculty/i.test(designation ?? "") ? "teacher" : "staff");

export interface CredentialRow { id: string; code: string; subject_id: string; valid_to: string | null; photo_storage_key: string | null }

/** Server-rendered QR and barcode. The QR holds only the public verify URL, never a name or number. */
function codes(origin: string, code: string) {
  return { qrSvg: verifyQrSvg(credentialVerifyUrl(origin, code)), barcodeSvg: code128Svg(code, 8, false) };
}

export function mapStudentIdCard(brand: CardBrand, s: Row, cred: CredentialRow, opts: { origin: string; session: string | null; photoUrl: string | null; bloodGroup?: string | null }): IdCardData {
  const cls = [s.class_label, s.section].filter(Boolean).join(" · ");
  return {
    brand, role: "student", name: s.full_name as string, subtitle: cls || null, idNumber: s.admission_no as string, idLabel: "Adm. No.",
    bloodGroup: opts.bloodGroup ?? null, photoUrl: opts.photoUrl, session: opts.session, validTill: longDate(cred.valid_to), cardNo: cred.code, ...codes(opts.origin, cred.code),
  };
}

export function mapStaffIdCard(brand: CardBrand, s: Row, cred: CredentialRow, opts: { origin: string; session: string | null; photoUrl: string | null }): IdCardData {
  return {
    brand, role: roleForStaff(s.designation as string | null), name: s.full_name as string, subtitle: (s.designation as string | null) ?? null, idNumber: (s.employee_code as string | null) ?? "—", idLabel: "Emp. Code",
    bloodGroup: null, photoUrl: opts.photoUrl, session: opts.session, validTill: longDate(cred.valid_to), cardNo: cred.code, ...codes(opts.origin, cred.code),
  };
}

export function mapAdmitCard(brand: CardBrand, a: {
  term: Row; student: Row; classLabel: string; sectionLabel: string; schedules: Row[]; subjectNames: Record<string, string>; cred: CredentialRow; origin: string; photoUrl: string | null;
}): AdmitCardData {
  const rows: AdmitRow[] = [...a.schedules]
    .sort((x, y) => String(x.exam_date ?? "9999").localeCompare(String(y.exam_date ?? "9999")) || String(x.start_time ?? "").localeCompare(String(y.start_time ?? "")))
    .map((r) => ({ date: examDay(r.exam_date as string | null), subject: a.subjectNames[String(r.subject_id)] ?? "Subject", time: examTime(r.start_time as string | null, r.duration_minutes as number | null), room: null, seat: null }));
  return {
    brand, examName: a.term.name as string, classLabel: a.classLabel, studentName: a.student.full_name as string, fatherName: (a.student.guardian_name as string | null) ?? null,
    classSection: [a.classLabel, a.sectionLabel].filter(Boolean).join(" · "), rollNo: a.student.admission_no as string, admissionNo: a.student.admission_no as string,
    dob: longDate(a.student.dob as string | null), photoUrl: a.photoUrl, rows, qrSvg: verifyQrSvg(credentialVerifyUrl(a.origin, a.cred.code)),
  };
}

export type CardScope =
  | { kind: "student"; id: string }
  | { kind: "staff"; id: string }
  | { kind: "section"; classId: string; sectionId: string | null }
  | { kind: "all-staff" };

export interface CardSheet<T> { cards: T[]; missing: Array<{ id: string; name: string }> }
export type PhotoResolver = (key: string) => Promise<string | null>;
type TenantInfo = { id: string; name: string; brandConfig: Record<string, unknown> | null; themeId?: string | null; logoUrl?: string | null;
  /** The signed-in person printing. When present, students outside their campus scope (S13) are dropped before any card is built. The print pages always set it (requireCardOffice). */
  viewerUserId?: string };

/** Keeps only the students the printing person may see; an out-of-scope student is simply absent, as if not enrolled. */
async function inViewerScope<R extends Row>(db: SupabaseClient, tenant: TenantInfo, rows: R[]): Promise<R[]> {
  if (!tenant.viewerUserId || rows.length === 0) return [...rows];
  const keep = new Set<string>();
  for (const part of chunked(rows.map((r) => r.id as string), 200)) {
    const { data } = await db.rpc("sis_students_in_scope_v1", { p_tenant_id: tenant.id, p_actor_id: tenant.viewerUserId, p_student_ids: part });
    for (const id of (data ?? []) as string[]) keep.add(id);
  }
  return rows.filter((r) => keep.has(r.id as string));
}

const chunked = <T,>(a: T[], n: number) => Array.from({ length: Math.ceil(a.length / n) }, (_, i) => a.slice(i * n, i * n + n));

async function liveCards(db: SupabaseClient, tenantId: string, subjectType: string, kind: string, ids: string[]) {
  const by = new Map<string, CredentialRow>();
  for (const part of chunked(ids, 200)) {
    const { data } = await db.from("campus_credentials").select("id, code, subject_id, valid_to, photo_storage_key").eq("tenant_id", tenantId).eq("subject_type", subjectType).eq("kind", kind).eq("status", "active").in("subject_id", part);
    for (const r of (data ?? []) as Row[]) by.set(r.subject_id as string, r as CredentialRow);
  }
  return by;
}

async function currentSession(db: SupabaseClient, tenantId: string): Promise<string | null> {
  const { data } = await db.from("academic_sessions").select("name").eq("tenant_id", tenantId).eq("is_current", true).maybeSingle();
  return ((data as Row | null)?.name as string | undefined) ?? null;
}

async function enrolledIds(db: SupabaseClient, tenantId: string, classId: string, sectionId: string | null) {
  let q = db.from("student_enrollments").select("student_id").eq("tenant_id", tenantId).eq("class_id", classId).eq("enrollment_status", "enrolled");
  if (sectionId) q = q.eq("section_id", sectionId);
  return [...new Set(((await q).data ?? []).map((r: Row) => r.student_id as string))];
}

/**
 * Loads the ID cards a scope needs. Only people who already hold a live card come back as cards; the rest are listed in `missing`
 * so the office can issue them first. Nothing is created here, so opening a print page never changes data.
 */
export async function loadIdCards(db: SupabaseClient, tenant: TenantInfo, scope: CardScope, origin: string, photo: PhotoResolver): Promise<CardSheet<IdCardData>> {
  const T = tenant.id;
  const brand = cardBrandFor(tenant);
  const session = await currentSession(db, T);
  const isStaff = scope.kind === "staff" || scope.kind === "all-staff";
  const people: Row[] = [];

  if (scope.kind === "student") {
    const { data } = await db.from("students").select("id, admission_no, full_name, class_label, section, status").eq("tenant_id", T).eq("id", scope.id).maybeSingle();
    if (data) people.push(data as Row);
  } else if (scope.kind === "section") {
    for (const part of chunked(await enrolledIds(db, T, scope.classId, scope.sectionId), 200)) {
      const { data } = await db.from("students").select("id, admission_no, full_name, class_label, section, status").eq("tenant_id", T).in("id", part).eq("status", "active");
      people.push(...((data ?? []) as Row[]));
    }
    people.sort((a, b) => String(a.full_name).localeCompare(String(b.full_name)));
  } else if (scope.kind === "staff") {
    const { data } = await db.from("staff_profiles").select("id, employee_code, full_name, designation, status").eq("tenant_id", T).eq("id", scope.id).maybeSingle();
    if (data) people.push(data as Row);
  } else {
    const { data } = await db.from("staff_profiles").select("id, employee_code, full_name, designation, status").eq("tenant_id", T).neq("status", "exited").order("full_name");
    people.push(...((data ?? []) as Row[]));
  }

  if (!isStaff) { const kept = await inViewerScope(db, tenant, people); people.length = 0; people.push(...kept); }
  const live = await liveCards(db, T, isStaff ? "staff" : "student", isStaff ? "staff" : "student", people.map((p) => p.id as string));
  const cards: IdCardData[] = [];
  const missing: Array<{ id: string; name: string }> = [];
  for (const p of people) {
    const cred = live.get(p.id as string);
    if (!cred) { missing.push({ id: p.id as string, name: p.full_name as string }); continue; }
    const photoUrl = cred.photo_storage_key ? await photo(cred.photo_storage_key) : null;
    cards.push(isStaff ? mapStaffIdCard(brand, p, cred, { origin, session, photoUrl }) : mapStudentIdCard(brand, p, cred, { origin, session, photoUrl }));
  }
  return { cards, missing };
}

/** Admit cards for one exam term, built from DronaIQ's own exam module (terms, schedules, enrolments). Null when the term or class is not this school's. */
export async function loadAdmitCards(db: SupabaseClient, tenant: TenantInfo, input: { examTermId: string; classId: string; sectionId: string | null; studentId?: string | null }, origin: string, photo: PhotoResolver): Promise<CardSheet<AdmitCardData> | null> {
  const T = tenant.id;
  const brand = cardBrandFor(tenant);
  const [term, cls, sec, sched] = await Promise.all([
    db.from("exam_terms").select("id, name").eq("tenant_id", T).eq("id", input.examTermId).maybeSingle(),
    db.from("classes").select("name").eq("tenant_id", T).eq("id", input.classId).maybeSingle(),
    input.sectionId ? db.from("sections").select("name").eq("tenant_id", T).eq("id", input.sectionId).maybeSingle() : Promise.resolve({ data: null }),
    db.from("exam_schedules").select("subject_id, exam_date, start_time, duration_minutes").eq("tenant_id", T).eq("exam_term_id", input.examTermId).eq("class_id", input.classId),
  ]);
  if (!term.data || !cls.data) return null;
  const schedules = (sched.data ?? []) as Row[];
  const subjectIds = [...new Set(schedules.map((s) => s.subject_id as string))];
  const subs = subjectIds.length ? ((await db.from("subjects").select("id, name").eq("tenant_id", T).in("id", subjectIds)).data ?? []) as Row[] : [];
  const subjectNames = Object.fromEntries(subs.map((s) => [s.id as string, s.name as string]));

  let ids = await enrolledIds(db, T, input.classId, input.sectionId);
  if (input.studentId) ids = ids.filter((i) => i === input.studentId);
  const students: Row[] = [];
  for (const part of chunked(ids, 200)) {
    const { data } = await db.from("students").select("id, admission_no, full_name, guardian_name, dob, status").eq("tenant_id", T).in("id", part).eq("status", "active");
    students.push(...((data ?? []) as Row[]));
  }
  students.sort((a, b) => String(a.full_name).localeCompare(String(b.full_name)));

  { const kept = await inViewerScope(db, tenant, students); students.length = 0; students.push(...kept); }
  const live = await liveCards(db, T, "exam_seat", "admit_card", students.map((s) => s.id as string));
  const cards: AdmitCardData[] = [];
  const missing: Array<{ id: string; name: string }> = [];
  for (const s of students) {
    const cred = live.get(s.id as string);
    if (!cred) { missing.push({ id: s.id as string, name: s.full_name as string }); continue; }
    const photoUrl = cred.photo_storage_key ? await photo(cred.photo_storage_key) : null;
    cards.push(mapAdmitCard(brand, { term: term.data as Row, student: s, classLabel: (cls.data as Row).name as string, sectionLabel: ((sec.data as Row | null)?.name as string) ?? "", schedules, subjectNames, cred, origin, photoUrl }));
  }
  return { cards, missing };
}
