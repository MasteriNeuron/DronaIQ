import { beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { as, createDb, denied } from "./harness";

/** Migration 046 on a throwaway in-memory Postgres: constraints, tenant isolation and who may read what. */
let db: PGlite;
const TA = "aaaaaaaa-0000-4000-8000-000000000001", TB = "bbbbbbbb-0000-4000-8000-000000000002";
const PRINCIPAL = "00000000-0000-4000-8000-0000000000a1", ADMIN = "00000000-0000-4000-8000-0000000000a2", PARENT = "00000000-0000-4000-8000-0000000000a3", OTHER = "00000000-0000-4000-8000-0000000000b1";
const S1 = "50000000-0000-4000-8000-000000000001";
const id = (n: number) => `10000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

beforeAll(async () => {
  db = await createDb();
  await db.exec(`
    insert into auth.users (id) values ('${PRINCIPAL}'), ('${ADMIN}'), ('${PARENT}'), ('${OTHER}');
    insert into public.tenants (id, slug, board, name) values ('${TA}', 'school-a', 'CBSE', 'School A'), ('${TB}', 'school-b', 'CBSE', 'School B');
    insert into public.tenant_memberships (tenant_id, user_id, role, status) values
      ('${TA}', '${PRINCIPAL}', 'principal', 'active'), ('${TA}', '${ADMIN}', 'admin_staff', 'active'), ('${TA}', '${PARENT}', 'parent', 'active'), ('${TB}', '${OTHER}', 'principal', 'active');
    insert into public.students (id, tenant_id, admission_no, full_name, class_label) values ('${S1}', '${TA}', 'A-1', 'Riya', '8');
    insert into public.feedback_tickets (id, tenant_id, ticket_no, kind, category, subject, body, submitted_by, due_at, confidential) values
      ('${id(1)}', '${TA}', 'FB/1', 'complaint', 'transport', 'Bus late', 'Late every day', '${PARENT}', now(), false),
      ('${id(2)}', '${TA}', 'FB/2', 'complaint', 'bullying', 'Teasing', 'Child is teased', null, now(), true);
    insert into public.feedback_ticket_events (tenant_id, ticket_id, event, note, internal) values
      ('${TA}', '${id(1)}', 'comment', 'public reply', false), ('${TA}', '${id(1)}', 'comment', 'staff only', true);
  `);
});
const q = async <T>(sql: string, p: unknown[] = []) => (await db.query<T>(sql, p)).rows;

describe("credentials (migration 046)", () => {
  const cred = (extra: string) => db.query(`insert into public.campus_credentials (tenant_id, kind, serial, code, subject_type, subject_id ${extra.split("|")[0]}) values ('${TA}', ${extra.split("|")[1]})`);
  it("accepts a good card and rejects a bad code, a bad photo key and a reversed date range", async () => {
    await cred(`|'student', 1, 'S0000001A', 'student', '${S1}'`);
    expect(await denied(cred(`|'student', 2, 'x0000002B', 'student', '${id(9)}'`))).toBe("23514");
    expect(await denied(cred(`, photo_storage_key|'student', 3, 'S0000003C', 'student', '${id(8)}', 'https://evil.test/a.jpg'`))).toBe("23514");
    expect(await denied(cred(`, valid_from, valid_to|'student', 4, 'S0000004D', 'student', '${id(7)}', '2026-04-01', '2026-03-01'`))).toBe("23514");
  });
  it("allows one live card per person, and a second after the first is revoked", async () => {
    expect(await denied(cred(`|'student', 5, 'S0000005E', 'student', '${S1}'`))).toBe("23505");
    await db.query(`update public.campus_credentials set status = 'revoked' where tenant_id = '${TA}' and code = 'S0000001A'`);
    await cred(`|'student', 6, 'S0000006F', 'student', '${S1}'`);
  });
  it("keeps codes unique within a school but lets another school use the same number", async () => {
    expect(await denied(cred(`|'staff', 7, 'S0000006F', 'staff', '${id(5)}'`))).toBe("23505");
    await db.query(`insert into public.campus_credentials (tenant_id, kind, serial, code, subject_type, subject_id) values ('${TB}', 'student', 6, 'S0000006F', 'student', '${id(6)}')`);
  });
  it("a scan survives its card being deleted, and a bad verdict is refused", async () => {
    const [c] = await q<{ id: string }>(`select id from public.campus_credentials where tenant_id = '${TA}' and code = 'S0000006F'`);
    await db.query(`insert into public.credential_scans (tenant_id, credential_id, code_scanned, verdict, source) values ('${TA}', $1, 'S0000006F', 'valid', 'usb_scanner')`, [c!.id]);
    expect(await denied(db.query(`insert into public.credential_scans (tenant_id, code_scanned, verdict, source) values ('${TA}', 'X', 'maybe', 'usb_scanner')`))).toBe("23514");
    await db.query(`delete from public.campus_credentials where id = $1`, [c!.id]);
    expect((await q<{ credential_id: string | null }>(`select credential_id from public.credential_scans where tenant_id = '${TA}'`))[0]!.credential_id).toBeNull();
  });
  it("a scan cannot point at another school's card", async () => {
    const [c] = await q<{ id: string }>(`select id from public.campus_credentials where tenant_id = '${TB}'`);
    expect(await denied(db.query(`insert into public.credential_scans (tenant_id, credential_id, code_scanned, verdict, source) values ('${TA}', $1, 'S', 'valid', 'usb_scanner')`, [c!.id]))).toBe("23503");
  });
});

describe("alumni (migration 046)", () => {
  const ins = (cols: string, vals: string) => db.query(`insert into public.alumni_profiles (tenant_id, full_name, passing_year ${cols}) values ('${TA}', 'Meera', 2015 ${vals})`);
  it("takes clean profile links and refuses look-alikes and scripts", async () => {
    await ins(`, linkedin_url, instagram_url, scholar_url`, `, 'https://www.linkedin.com/in/meera-singh', 'https://www.instagram.com/meera.s/', 'https://scholar.google.com/citations?user=abcdEFGH12'`);
    for (const [col, bad] of [["linkedin_url", "https://evil.test/www.linkedin.com/in/x"], ["linkedin_url", "javascript:alert(1)"], ["instagram_url", "https://www.instagram.com/x"], ["scholar_url", "https://scholar.google.com.evil.test/citations?user=abcdEFGH12"], ["website_url", "ftp://x.test"]] as const) {
      expect(await denied(ins(`, ${col}`, `, '${bad}'`)), `${col}: ${bad}`).toBe("23514");
    }
  });
  it("refuses a year out of range, an unknown occupation and a blank name", async () => {
    expect(await denied(db.query(`insert into public.alumni_profiles (tenant_id, full_name, passing_year) values ('${TA}', 'Old', 1900)`))).toBe("23514");
    expect(await denied(ins(`, occupation`, `, 'wizard'`))).toBe("23514");
    expect(await denied(db.query(`insert into public.alumni_profiles (tenant_id, full_name, passing_year) values ('${TA}', '   ', 2015)`))).toBe("23514");
  });
  it("a new sign-up is pending and not in the directory by default", async () => {
    const [r] = await q<{ status: string; directory_consent: boolean }>(`select status, directory_consent from public.alumni_profiles where tenant_id = '${TA}' limit 1`);
    expect(r).toEqual({ status: "pending", directory_consent: false });
  });
});

describe("desk, lost and found, classroom links, push (migration 046)", () => {
  it("lost and found refuses a photo key that is a URL, and ticket numbers repeat only across schools", async () => {
    expect(await denied(db.query(`insert into public.lost_found_items (tenant_id, item_no, kind, category, title, happened_on, photo_storage_key) values ('${TA}', 'LF/1', 'lost', 'bag', 'Blue bag', '2026-12-01', 'https://x.test/a.jpg')`))).toBe("23514");
    expect(await denied(db.query(`insert into public.feedback_tickets (tenant_id, ticket_no, kind, category, subject, body, due_at) values ('${TA}', 'FB/1', 'feedback', 'other', 'Hello', 'Hello there', now())`))).toBe("23505");
    await db.query(`insert into public.feedback_tickets (tenant_id, ticket_no, kind, category, subject, body, due_at) values ('${TB}', 'FB/1', 'feedback', 'other', 'Hello', 'Hello there', now())`);
  });
  it("classroom links accept only Google addresses", async () => {
    await db.query(`insert into public.classes (id, tenant_id, name, code) values ('${id(50)}', '${TA}', 'Class 8', 'C8')`);
    const good = db.query(`insert into public.classroom_links (tenant_id, class_id, label, url, link_kind) values ('${TA}', '${id(50)}', 'Maths', 'https://classroom.google.com/c/abc', 'classroom')`);
    await good;
    expect(await denied(db.query(`insert into public.classroom_links (tenant_id, class_id, label, url, link_kind) values ('${TA}', '${id(50)}', 'Bad', 'https://classroom.google.com.evil.test/x', 'classroom')`))).toBe("23514");
    expect(await denied(db.query(`insert into public.classroom_links (tenant_id, class_id, label, url, link_kind) values ('${TA}', '${id(50)}', 'Bad', 'http://classroom.google.com/x', 'classroom')`))).toBe("23514");
  });
  it("push endpoints must be https and are unique", async () => {
    expect(await denied(db.query(`insert into public.push_subscriptions (tenant_id, user_id, endpoint, p256dh, auth) values ('${TA}', '${PARENT}', 'http://fcm.googleapis.com/x', 'k', 'a')`))).toBe("23514");
    await db.query(`insert into public.push_subscriptions (tenant_id, user_id, endpoint, p256dh, auth) values ('${TA}', '${PARENT}', 'https://fcm.googleapis.com/x', 'k', 'a')`);
    expect(await denied(db.query(`insert into public.push_subscriptions (tenant_id, user_id, endpoint, p256dh, auth) values ('${TA}', '${PARENT}', 'https://fcm.googleapis.com/x', 'k', 'a')`))).toBe("23505");
  });
});

describe("who can read what (row level security)", () => {
  const rows = (actor: { role: "authenticated" | "anon"; userId?: string }, sql: string) => as(db, actor, async () => (await db.query<Record<string, unknown>>(sql)).rows);
  it("nobody on the client side can write, and push keys are not readable at all", async () => {
    for (const role of ["anon", "authenticated"] as const) {
      expect(await denied(as(db, { role, userId: PRINCIPAL }, () => db.query(`select 1 from public.push_subscriptions`)))).toBe("42501");
      expect(await denied(as(db, { role, userId: PRINCIPAL }, () => db.query(`insert into public.alumni_profiles (tenant_id, full_name, passing_year) values ('${TA}', 'X', 2015)`)))).toBe("42501");
    }
    expect(await denied(as(db, { role: "anon" }, () => db.query(`select 1 from public.campus_credentials`)))).toBe("42501");
  });
  it("a principal sees all of their school's tickets and none from another school", async () => {
    const t = await rows({ role: "authenticated", userId: PRINCIPAL }, `select ticket_no from public.feedback_tickets order by ticket_no`);
    expect(t.map((r) => r.ticket_no)).toEqual(["FB/1", "FB/2"]);
    const b = await rows({ role: "authenticated", userId: OTHER }, `select tenant_id, subject from public.feedback_tickets`);
    expect(b).toEqual([{ tenant_id: TB, subject: "Hello" }]); // only school B's own ticket, never school A's
  });
  it("admin staff do not see confidential tickets; a parent sees only their own", async () => {
    expect((await rows({ role: "authenticated", userId: ADMIN }, `select ticket_no from public.feedback_tickets`)).map((r) => r.ticket_no)).toEqual(["FB/1"]);
    expect((await rows({ role: "authenticated", userId: PARENT }, `select ticket_no from public.feedback_tickets`)).map((r) => r.ticket_no)).toEqual(["FB/1"]);
  });
  it("staff-only notes never reach the parent, but the principal reads them", async () => {
    expect((await rows({ role: "authenticated", userId: PARENT }, `select note from public.feedback_ticket_events`)).map((r) => r.note)).toEqual(["public reply"]);
    expect((await rows({ role: "authenticated", userId: PRINCIPAL }, `select note from public.feedback_ticket_events order by note`)).map((r) => r.note)).toEqual(["public reply", "staff only"]);
  });
  it("a parent cannot read credentials or the alumni list", async () => {
    expect(await rows({ role: "authenticated", userId: PARENT }, `select 1 from public.campus_credentials`)).toEqual([]);
    expect(await rows({ role: "authenticated", userId: PARENT }, `select 1 from public.alumni_profiles`)).toEqual([]);
  });
});
