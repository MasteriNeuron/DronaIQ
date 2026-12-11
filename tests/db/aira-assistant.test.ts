import { beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { as, createDb, denied } from "./harness";

/** Migration 047 (Aira) on a throwaway Postgres: constraints, tenant isolation, and who may read what. */
let db: PGlite;
const TA = "aaaaaaaa-0000-4000-8000-000000000001", TB = "bbbbbbbb-0000-4000-8000-000000000002";
const PRINCIPAL = "00000000-0000-4000-8000-0000000000a1", PARENT = "00000000-0000-4000-8000-0000000000a3", OTHER = "00000000-0000-4000-8000-0000000000b1";
const V = "v:" + "a".repeat(64), V2 = "v:" + "b".repeat(64);
const q = async <T>(sql: string, p: unknown[] = []) => (await db.query<T>(sql, p)).rows;

beforeAll(async () => {
  db = await createDb();
  await db.exec(`
    insert into auth.users (id) values ('${PRINCIPAL}'), ('${PARENT}'), ('${OTHER}');
    insert into public.tenants (id, slug, board, name) values ('${TA}', 'school-a', 'CBSE', 'School A'), ('${TB}', 'school-b', 'CBSE', 'School B');
    insert into public.tenant_memberships (tenant_id, user_id, role, status) values
      ('${TA}', '${PRINCIPAL}', 'principal', 'active'), ('${TA}', '${PARENT}', 'parent', 'active'), ('${TB}', '${OTHER}', 'principal', 'active');
    insert into public.school_assistant_settings (tenant_id, contact_phone, contact_email) values ('${TA}', '+919876543210', 'office@school-a.in');
    insert into public.school_assistant_settings (tenant_id) values ('${TB}');
    insert into public.school_assistant_facts (tenant_id, topic, question, answer, audience) values
      ('${TA}', 'fees', 'What are the fees?', 'Rs 3,000 a month for Nursery.', 'public'),
      ('${TA}', 'general', 'Staff WiFi password?', 'not for families', 'staff_only'),
      ('${TB}', 'fees', 'Fees?', 'School B fees', 'public');
  `);
});

describe("settings (migration 047)", () => {
  it("rejects bad phone numbers, emails, map links and avatars", async () => {
    const set = (col: string, v: string) => db.query(`update public.school_assistant_settings set ${col} = $1 where tenant_id = '${TA}'`, [v]);
    expect(await denied(set("contact_phone", "98765"))).toBe("23514");
    expect(await denied(set("contact_email", "not-an-email"))).toBe("23514");
    expect(await denied(set("map_url", "https://evil.test/maps"))).toBe("23514");
    expect(await denied(set("avatar_key", "robot-99"))).toBe("23514");
    expect(await denied(set("avatar_key", "custom"))).toBe("23514"); // no uploaded file yet
    expect(await denied(set("custom_avatar_data", "A".repeat(13660)))).toBe("23514");
    await set("map_url", "https://maps.app.goo.gl/abc123");
    await set("avatar_key", "f03");
  });
  it("only allows known quick actions and languages", async () => {
    expect(await denied(db.query(`update public.school_assistant_settings set quick_actions = array['admissions','hack'] where tenant_id = '${TA}'`))).toBe("23514");
    expect(await denied(db.query(`update public.school_assistant_settings set languages = array['xx'] where tenant_id = '${TA}'`))).toBe("23514");
    await db.query(`update public.school_assistant_settings set languages = array['en','hi','ta'] where tenant_id = '${TA}'`);
  });
  it("a principal reads only their own school's settings; parents and visitors read none", async () => {
    const mine = await as(db, { role: "authenticated", userId: PRINCIPAL }, () => q<{ tenant_id: string }>(`select tenant_id from public.school_assistant_settings`));
    expect(mine.map((r) => r.tenant_id)).toEqual([TA]);
    expect(await as(db, { role: "authenticated", userId: PARENT }, () => q(`select 1 from public.school_assistant_settings`))).toHaveLength(0);
    expect(await denied(as(db, { role: "anon" }, () => q(`select 1 from public.school_assistant_settings`)))).toBe("42501");
    expect(await denied(as(db, { role: "authenticated", userId: PRINCIPAL }, () => q(`update public.school_assistant_settings set greeting = 'x'`)))).toBe("42501");
  });
});

describe("facts", () => {
  it("parents see their school's public facts only, never staff-only ones or another school's", async () => {
    const rows = await as(db, { role: "authenticated", userId: PARENT }, () => q<{ answer: string }>(`select answer from public.school_assistant_facts`));
    expect(rows.map((r) => r.answer)).toEqual(["Rs 3,000 a month for Nursery."]);
    const b = await as(db, { role: "authenticated", userId: OTHER }, () => q<{ answer: string }>(`select answer from public.school_assistant_facts`));
    expect(b.map((r) => r.answer)).toEqual(["School B fees"]);
  });
  it("refuses links that are not https", async () => {
    expect(await denied(db.query(`insert into public.school_assistant_facts (tenant_id, topic, question, answer, link_url) values ('${TA}', 'faq', 'Q?', 'A', 'javascript:alert(1)')`))).toBe("23514");
  });
});

describe("moderation and restrictions", () => {
  it("absorbs duplicate reports of the same message by the same person", async () => {
    const msg = "60000000-0000-4000-8000-000000000001";
    const report = () => db.query(`insert into public.chatbot_moderation_events (tenant_id, message_id, subject_key, source, reporter_key, category) values ('${TA}', $1, '${V}', 'user_report', '${V2}', 'abuse')`, [msg]);
    await report();
    expect(await denied(report())).toBe("23505");
  });
  it("keeps one active restriction per person, and never longer than 30 days", async () => {
    const add = (days: number) => db.query(`insert into public.chatbot_restrictions (tenant_id, subject_key, reason, ends_at) values ('${TA}', '${V}', 'three valid reports', now() + make_interval(days => ${days}))`);
    expect(await denied(add(31))).toBe("23514");
    await add(3);
    expect(await denied(add(3))).toBe("23505");
    await db.query(`update public.chatbot_restrictions set status = 'lifted', lifted_at = now(), lift_note = 'false report' where tenant_id = '${TA}' and subject_key = '${V}'`);
    await add(3);
  });
  it("another school's principal cannot see this school's reports or restrictions", async () => {
    expect(await as(db, { role: "authenticated", userId: OTHER }, () => q(`select 1 from public.chatbot_moderation_events union all select 1 from public.chatbot_restrictions`))).toHaveLength(0);
    expect((await as(db, { role: "authenticated", userId: PRINCIPAL }, () => q(`select 1 from public.chatbot_restrictions`))).length).toBe(2);
    expect(await as(db, { role: "authenticated", userId: PARENT }, () => q(`select 1 from public.chatbot_restrictions`))).toHaveLength(0);
  });
});

describe("handover and notices", () => {
  it("needs consent and an Indian mobile number", async () => {
    const ins = (consent: boolean, phone: string) => db.query(`insert into public.chatbot_handover_requests (tenant_id, kind, contact_name, phone, consent, consent_text) values ('${TA}', 'callback', 'Asha', $1, $2, 'I agree')`, [phone, consent]);
    expect(await denied(ins(false, "+919876543210"))).toBe("23514");
    expect(await denied(ins(true, "12345"))).toBe("23514");
    await ins(true, "+919876543210");
  });
  it("accepts the new notice categories and rejects unknown ones", async () => {
    const ins = (cat: string) => db.query(`insert into public.school_announcements (tenant_id, title, body, category) values ('${TA}', 'Closed tomorrow', 'Rain', $1)`, [cat]);
    await ins("weather_closure");
    await ins("emergency"); // older category still valid
    expect(await denied(ins("party"))).toBe("23514");
  });
  it("adds to the daily counts without losing concurrent updates", async () => {
    const bump = (topics: string) => db.query(`select public.aira_bump_stats('${TA}', '2026-12-11', '{"questions":1,"unanswered":1}'::jsonb, $1::jsonb)`, [topics]);
    await bump('{"fees":1}'); await bump('{"fees":1,"transport":2}'); await bump('{}');
    const [r] = await q<{ questions: number; unanswered: number; topics: Record<string, number> }>(`select questions, unanswered, topics from public.school_assistant_daily_stats where tenant_id = '${TA}'`);
    expect(r).toMatchObject({ questions: 3, unanswered: 3, topics: { fees: 2, transport: 2 } });
    expect(await as(db, { role: "authenticated", userId: OTHER }, () => q(`select 1 from public.school_assistant_daily_stats`))).toHaveLength(0);
    expect(await denied(as(db, { role: "authenticated", userId: PRINCIPAL }, () => q(`select public.aira_bump_stats('${TA}', '2026-12-11', '{}'::jsonb)`)))).toBe("42501");
  });
});
