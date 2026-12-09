import { describe, expect, it } from "vitest";
import { fakeDb } from "./helpers/fake-db";
import { cardBrandFor, examDay, examTime, loadAdmitCards, loadIdCards, logoKeyFor, longDate, roleForStaff } from "@/lib/modules/credentials/cards";
import { createCredentialsService } from "@/lib/modules/credentials/service";
import type { CampusOpsActor } from "@/lib/modules/campus-ops/shared";

const T = "11111111-1111-4111-8111-111111111111";
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const admin: CampusOpsActor = { tenantId: T, userId: id(900), role: "admin_staff" };
const tenant = { id: T, name: "Nalanda Public School", brandConfig: { contact: { address: "Lucknow", phone: "0522-1" }, cards: { theme: "evergreen-heritage", name_local: "नालंदा पब्लिक स्कूल" } } };
const photo = async (k: string) => `https://cdn.test/${k}`;
const PHOTO = `tenants/${T}/private/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa.jpg`;
const ORIGIN = "https://nalanda.dronaiq.in";

const seed = () => fakeDb({
  academic_sessions: [{ tenant_id: T, name: "2026-27", is_current: true }],
  students: [
    { id: id(1), tenant_id: T, admission_no: "A-1", full_name: "Riya Sharma", class_label: "8", section: "A", status: "active", guardian_name: "Mohan Sharma", dob: "2013-04-09" },
    { id: id(2), tenant_id: T, admission_no: "A-2", full_name: "Aman Verma", class_label: "8", section: "A", status: "active" },
    { id: id(3), tenant_id: T, admission_no: "A-3", full_name: "Left Kid", class_label: "8", section: "A", status: "left" },
    { id: id(4), tenant_id: "22222222-2222-4222-8222-222222222222", admission_no: "X-1", full_name: "Other School", class_label: "8", section: "A", status: "active" },
  ],
  student_enrollments: [1, 2, 3].map((n) => ({ tenant_id: T, student_id: id(n), class_id: id(50), section_id: id(60), enrollment_status: "enrolled" })),
  staff_profiles: [{ id: id(10), tenant_id: T, employee_code: "E-7", full_name: "Sunil Tiwari", designation: "TGT Maths", status: "active" }, { id: id(11), tenant_id: T, employee_code: "E-8", full_name: "Gone", designation: "Clerk", status: "exited" }],
  classes: [{ id: id(50), tenant_id: T, name: "Class 8" }], sections: [{ id: id(60), tenant_id: T, class_id: id(50), name: "A" }],
  subjects: [{ id: id(70), tenant_id: T, name: "Hindi" }, { id: id(71), tenant_id: T, name: "Maths" }],
  exam_terms: [{ id: id(80), tenant_id: T, name: "Half-yearly 2026" }],
  exam_schedules: [
    { tenant_id: T, exam_term_id: id(80), class_id: id(50), subject_id: id(71), exam_date: "2026-09-16", start_time: "09:00:00", duration_minutes: 180 },
    { tenant_id: T, exam_term_id: id(80), class_id: id(50), subject_id: id(70), exam_date: "2026-09-14", start_time: "09:00:00", duration_minutes: 150 },
  ],
}, { campus_credentials: [["tenant_id", "kind", "serial"]] });

describe("card helpers", () => {
  it("formats dates and exam times", () => {
    expect(longDate("2027-03-31")).toBe("31 Mar 2027");
    expect(longDate(null)).toBeNull();
    expect(examDay("2026-09-14")).toBe("Mon 14 Sep");
    expect(examDay(null)).toBe("To be announced");
    expect(examTime("09:00:00", 150)).toBe("09:00 – 11:30");
    expect(examTime("09:00:00", null)).toBe("09:00");
    expect(examTime(null, 60)).toBe("To be announced");
  });
  it("takes the colour theme from the school's card setting, then its website theme, then the default; free colours are ignored", () => {
    expect(cardBrandFor(tenant).theme).toBe("evergreen-heritage");
    expect(cardBrandFor(tenant).schoolNameLocal).toBe("नालंदा पब्लिक स्कूल");
    expect(cardBrandFor({ name: "X", brandConfig: { cards: { theme: "#ff0000" } }, themeId: "linear-slate" }).theme).toBe("linear-slate");
    expect(cardBrandFor({ name: "X", brandConfig: { cards: { theme: "red; background:url(x)" } }, themeId: "unknown" }).theme).toBe("royal-oxford");
    expect(cardBrandFor({ name: "X", brandConfig: null }).theme).toBe("royal-oxford");
  });
  it("tells teachers from other staff", () => {
    expect(roleForStaff("TGT Maths")).toBe("teacher");
    expect(roleForStaff("Accountant")).toBe("staff");
    expect(roleForStaff(null)).toBe("staff");
  });
});

describe("ID cards from real rows", () => {
  it("a class sheet holds only active enrolled students who have a live card; the rest are listed as missing", async () => {
    const { db } = seed();
    const svc = createCredentialsService(db);
    const c = await svc.issue(admin, { subject_type: "student", subject_id: id(1), valid_to: "2027-03-31" });
    await svc.setPhoto(admin, c.id as string, { photo_storage_key: PHOTO });
    const sheet = await loadIdCards(db, tenant, { kind: "section", classId: id(50), sectionId: id(60) }, ORIGIN, photo);
    expect(sheet.cards).toHaveLength(1);
    expect(sheet.missing).toEqual([{ id: id(2), name: "Aman Verma" }]); // the student who left and the other school's student never appear
    const card = sheet.cards[0]!;
    expect(card).toMatchObject({ role: "student", name: "Riya Sharma", subtitle: "8 · A", idNumber: "A-1", session: "2026-27", validTill: "31 Mar 2027", cardNo: c.code, bloodGroup: null });
    expect(card.photoUrl).toBe(`https://cdn.test/${PHOTO}`);
    expect(card.qrSvg).toContain("<svg");
    expect(card.qrSvg).not.toContain("Riya"); // the QR carries the verify link only
  });
  it("staff sheet skips people who left; a retired card is not printed", async () => {
    const { db } = seed();
    const svc = createCredentialsService(db);
    const c = await svc.issue(admin, { subject_type: "staff", subject_id: id(10) });
    const all = await loadIdCards(db, tenant, { kind: "all-staff" }, ORIGIN, photo);
    expect(all.cards.map((x) => [x.name, x.role, x.idNumber])).toEqual([["Sunil Tiwari", "teacher", "E-7"]]);
    expect(all.missing).toEqual([]);
    await svc.setStatus(admin, c.id as string, { status: "lost" });
    const after = await loadIdCards(db, tenant, { kind: "staff", id: id(10) }, ORIGIN, photo);
    expect(after.cards).toHaveLength(0);
    expect(after.missing).toHaveLength(1);
  });
  it("another school's student is simply not found", async () => {
    const { db } = seed();
    const sheet = await loadIdCards(db, tenant, { kind: "student", id: id(4) }, ORIGIN, photo);
    expect(sheet).toEqual({ cards: [], missing: [] });
  });
});

describe("admit cards from DronaIQ's exam module", () => {
  it("lists papers by date, uses the student's own card, and leaves room and seat empty", async () => {
    const { db } = seed();
    await createCredentialsService(db).issue(admin, { subject_type: "exam_seat", subject_id: id(1) });
    const sheet = await loadAdmitCards(db, tenant, { examTermId: id(80), classId: id(50), sectionId: id(60) }, ORIGIN, photo);
    expect(sheet!.cards).toHaveLength(1);
    expect(sheet!.missing.map((m) => m.name)).toEqual(["Aman Verma"]);
    const a = sheet!.cards[0]!;
    expect(a).toMatchObject({ examName: "Half-yearly 2026", studentName: "Riya Sharma", fatherName: "Mohan Sharma", classSection: "Class 8 · A", dob: "9 Apr 2013" });
    expect(a.rows.map((r) => [r.date, r.subject, r.time, r.room, r.seat])).toEqual([
      ["Mon 14 Sep", "Hindi", "09:00 – 11:30", null, null],
      ["Wed 16 Sep", "Maths", "09:00 – 12:00", null, null],
    ]);
  });
  it("an exam term from another school gives null", async () => {
    const { db } = seed();
    expect(await loadAdmitCards(db, tenant, { examTermId: id(99), classId: id(50), sectionId: null }, ORIGIN, photo)).toBeNull();
  });
});

describe("bulk issue and card photo", () => {
  it("issues to everyone without a live card and skips the rest", async () => {
    const { db, tables } = seed();
    const svc = createCredentialsService(db);
    await svc.issue(admin, { subject_type: "student", subject_id: id(1) });
    const out = await svc.issueMany(admin, { subject_type: "student", subject_ids: [id(1), id(2)] });
    expect(out).toEqual({ issued: 1, already_had: 1 });
    expect(tables.campus_credentials!.filter((r) => r.status === "active")).toHaveLength(2);
  });
  it("refuses bulk issue for a subject that is not this school's", async () => {
    const { db } = seed();
    await expect(createCredentialsService(db).issueMany(admin, { subject_type: "student", subject_ids: [id(4)] })).rejects.toMatchObject({ status: 404 });
  });
  it("a photo key must be a storage key, never a URL or a path that climbs out", async () => {
    const { db } = seed();
    const svc = createCredentialsService(db);
    const c = await svc.issue(admin, { subject_type: "student", subject_id: id(1) });
    const other = `tenants/22222222-2222-4222-8222-222222222222/private/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa.jpg`;
    for (const bad of ["https://evil.test/a.jpg", "data:image/png;base64,AAA", "/etc/passwd", `${T}/../x`, other, `tenants/${T}/public/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa.jpg`, `tenants/${T}/private/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa.pdf`]) await expect(svc.setPhoto(admin, c.id as string, { photo_storage_key: bad })).rejects.toThrow();
    await expect(svc.setPhoto(admin, id(1234), { photo_storage_key: null })).rejects.toMatchObject({ status: 404 });
    expect((await svc.setPhoto(admin, c.id as string, { photo_storage_key: PHOTO })).photo_storage_key).toBe(PHOTO);
  });
});

describe("roster for the issuing screen", () => {
  it("lists a class with who has a card and a photo, and never another school's people", async () => {
    const { db } = seed();
    const svc = createCredentialsService(db);
    const c = await svc.issue(admin, { subject_type: "student", subject_id: id(1) });
    await svc.setPhoto(admin, c.id as string, { photo_storage_key: PHOTO });
    const r = await svc.roster(admin, { kind: "student", class_id: id(50), section_id: id(60) });
    expect(r.map((x) => [x.name, x.number, x.card?.code ?? null, x.card?.has_photo ?? null])).toEqual([["Aman Verma", "A-2", null, null], ["Riya Sharma", "A-1", c.code, true]]);
    await expect(svc.roster(admin, { kind: "student" })).rejects.toMatchObject({ status: 400 });
    expect((await svc.roster(admin, { kind: "staff" })).map((x) => x.name)).toEqual(["Sunil Tiwari"]);
  });
});

describe("school logo on cards", () => {
  const LOGO = `tenants/${T}/private/bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb.png`;
  it("the brand carries the signed logo link, and none when there is no logo", () => {
    expect(cardBrandFor({ ...tenant, logoUrl: "https://cdn.test/logo.png" }).logoUrl).toBe("https://cdn.test/logo.png");
    expect(cardBrandFor(tenant).logoUrl).toBeNull();
  });
  it("only this school's own private image counts as the logo key", () => {
    expect(logoKeyFor(T, { cards: { logo_key: LOGO } })).toBe(LOGO);
    for (const bad of ["https://evil.test/a.png", `tenants/22222222-2222-4222-8222-222222222222/private/bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb.png`, `tenants/${T}/private/../x.png`, `tenants/${T}/private/bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb.svg`, 12, null]) expect(logoKeyFor(T, { cards: { logo_key: bad } })).toBeNull();
    expect(logoKeyFor(T, null)).toBeNull();
  });
  it("saving the logo keeps the other card settings, and removing it clears only the logo", async () => {
    const { db, tables } = fakeDb({ tenants: [{ id: T, brand_config: { cards: { theme: "evergreen-heritage" }, contact: { phone: "1" } } }] });
    const svc = createCredentialsService(db);
    await svc.setLogo(admin, { logo_storage_key: LOGO });
    expect(tables.tenants![0]!.brand_config).toEqual({ cards: { theme: "evergreen-heritage", logo_key: LOGO }, contact: { phone: "1" } });
    await svc.setLogo(admin, { logo_storage_key: null });
    expect(tables.tenants![0]!.brand_config).toEqual({ cards: { theme: "evergreen-heritage" }, contact: { phone: "1" } });
  });
  it("refuses a logo key that is a URL, another school's, or not an image", async () => {
    const { db } = fakeDb({ tenants: [{ id: T, brand_config: {} }] });
    for (const bad of ["https://evil.test/a.png", `tenants/${T}/public/bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb.png`, `tenants/${T}/private/bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb.svg`]) await expect(createCredentialsService(db).setLogo(admin, { logo_storage_key: bad })).rejects.toThrow();
  });
});
