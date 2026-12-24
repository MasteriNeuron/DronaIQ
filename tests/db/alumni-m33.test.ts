/**
 * Module 33 — Alumni & Advancement, on one database with M3 (students), M11/M12 (untouched), M18 (notices), M25 (documents), M27/M28 (roles, campus scope).
 * Synthetic data only. The money model is honest: a pledge is a commitment, a contribution is reported then confirmed by a different person.
 */
import { beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { createDb } from "./harness";
import { pgliteRpc } from "./rpcAdapter";
import { seedMulticampus, T, C, U } from "./multicampus-fixture";
import { call, RpcError, type Rpc } from "@/lib/db/rpc";

type Any = ReturnType<typeof JSON.parse>;
let db: PGlite, rpc: Rpc;
const A = T.A, B = T.B;
const h = (fn: string, actor: string, args: Record<string, unknown> = {}, tenant = A) => call<Any>(rpc, fn, { p_tenant_id: tenant, p_actor_id: actor, ...args });
const code = async (p: PromiseLike<unknown>) => { try { await p; } catch (e) { if (e instanceof RpcError) return e.code; return String(e); } throw new Error("expected an error"); };
const q = async <R = Record<string, unknown>>(sql: string) => (await db.query<R>(sql)).rows;
const stu = (n: number) => `a${String(n).padStart(7, "0")}-0000-4000-8000-0000000000f1`;
const uid = (n: number) => `f${String(n).padStart(7, "0")}-0000-4000-8000-000000000001`;
// alumni accounts (school members with no staff duty), plus staff who will hold only alumni duties
const AL = { a1: uid(1), a2: uid(2), a3: uid(3), a4: uid(4), a5: uid(5), stranger: uid(6) };
const ST = { fund: uid(11), fin: uid(12), coord: uid(13), mod: uid(14), aud: uid(15), evt: uid(16), aadm: uid(17), ncoord: uid(18) };
const TODAY = new Date(Date.now() + 5.5 * 3_600_000).toISOString().slice(0, 10); // the school day in India, as the database counts it
const P: Record<string, string> = {}; // ids by alias

beforeAll(async () => {
  db = await createDb(); rpc = pgliteRpc(db); await seedMulticampus(db);
  const all = [...Object.values(AL), ...Object.values(ST)];
  await db.exec(`insert into auth.users (id) values ${all.map((u) => `('${u}')`).join(",")};
    insert into public.tenant_memberships (tenant_id, user_id, role, status) values
    ${Object.values(AL).filter((u) => u !== AL.stranger).map((u) => `('${A}', '${u}', 'student', 'active')`).join(",")},
    ${Object.values(ST).map((u) => `('${A}', '${u}', 'admin_staff', 'active')`).join(",")};
    insert into public.membership_scopes (tenant_id, membership_id, kind, ref_id, ref_label) select '${A}', m.id, 'campus', null, '*' from public.tenant_memberships m where m.tenant_id = '${A}' and m.user_id in (${Object.values(ST).filter((u) => u !== ST.ncoord).map((u) => `'${u}'`).join(",")});
    insert into public.membership_scopes (tenant_id, membership_id, kind, ref_id) select '${A}', m.id, 'campus', '${C.north}' from public.tenant_memberships m where m.tenant_id = '${A}' and m.user_id = '${ST.ncoord}';
    update public.students set status = 'alumni', left_on = '2024-03-31' where id in ('${stu(1)}', '${stu(2)}', '${stu(13)}');`);
}, 600_000);

describe("1 staff duties and the capability model", () => {
  it("only an administrator can give alumni duties, and never to a parent or student", async () => {
    expect(await code(h("alu_staff_assign_v1", U.office, { p_user_id: ST.fund, p_role: "fundraising" }))).toBe("42501");
    expect(await code(h("alu_staff_assign_v1", U.pA, { p_user_id: AL.a1, p_role: "coordinator" }))).toBe("22023");
    expect(await code(h("alu_staff_assign_v1", U.pA, { p_user_id: ST.fund, p_role: "treasurer" }))).toBe("22023");
    for (const [u, r] of [[ST.fund, "fundraising"], [ST.coord, "coordinator"], [ST.mod, "moderator"], [ST.aud, "auditor"], [ST.evt, "events"], [ST.aadm, "alumni_admin"]] as const) await h("alu_staff_assign_v1", U.pA, { p_user_id: u, p_role: r });
    await h("alu_staff_assign_v1", U.pA, { p_user_id: ST.ncoord, p_role: "coordinator", p_campus_id: C.north });
    expect((await h("alu_staff_list_v1", U.pA)).length).toBeGreaterThanOrEqual(7);
  });
  it("a campus-scoped principal cannot assign school-wide duties", async () => {
    expect(await code(h("alu_staff_assign_v1", U.cpMain, { p_user_id: ST.mod, p_role: "moderator" }))).toBe("42501");
  });
  it("a teacher and an alumnus have no alumni staff powers", async () => {
    expect(await code(h("alu_profiles_v1", U.teacher))).toBe("42501");
    expect(await code(h("alu_profiles_v1", AL.a1))).toBe("42501");
  });
});

describe("2 profiles: from a verified student record, duplicates, verification and merge", () => {
  it("converts a student who has left, copying only the name and class, without touching the student row", async () => {
    const before = await q(`select * from public.students where id = '${stu(1)}'`);
    const p = await h("alu_profile_from_student_v1", U.pA, { p_student_id: stu(1), p: { programme: "Science", batch: "2024-A" } });
    P.s1 = p.id; expect(p.status).toBe("verified"); expect(p.passing_year).toBe(2024); expect(p.campus_id).toBe(C.main);
    expect(JSON.stringify(await q(`select * from public.students where id = '${stu(1)}'`))).toBe(JSON.stringify(before));
    expect((await q(`select email, phone from public.alumni_profiles where id = '${p.id}'`))[0]).toEqual({ email: null, phone: null });
    expect((await q<Any>(`select count(*)::int n from public.alu_attendance where profile_id = '${p.id}'`))[0]!.n).toBe(1);
    const again = await h("alu_profile_from_student_v1", U.pA, { p_student_id: stu(1) });
    expect(again.id).toBe(p.id); expect(again.replayed).toBe(true);
  });
  it("refuses a student who is still enrolled, and a student of another school", async () => {
    expect(await code(h("alu_profile_from_student_v1", U.pA, { p_student_id: stu(3) }))).toBe("P0409");
    expect(await code(h("alu_profile_from_student_v1", U.pA, { p_student_id: stu(1) }, B))).toMatch(/42501|P0404/);
  });
  it("a campus-scoped principal cannot convert a student of another campus", async () => {
    expect(await code(h("alu_profile_from_student_v1", U.cpMain, { p_student_id: stu(13) }))).toBe("42501");
    expect((await h("alu_profile_from_student_v1", U.pA, { p_student_id: stu(13) })).campus_id).toBe(C.north);
  });
  it("creates a manual profile that starts pending, and warns about a probable duplicate", async () => {
    const a = await h("alu_profile_create_v1", U.pA, { p: { full_name: "Asha Verma", passing_year: 2018, campus_id: C.north, programme: "Commerce", email: "asha@example.test" } });
    expect(a.status).toBe("pending"); P.asha = a.id;
    expect(await code(h("alu_profile_create_v1", U.pA, { p: { full_name: "Asha Verma", passing_year: 2018, campus_id: C.north, email: "asha.v@example.test" } }))).toBe("P0409");
    const d = await h("alu_profile_create_v1", U.pA, { p: { full_name: "Asha Verma", passing_year: 2018, campus_id: C.north, email: "asha.v@example.test", confirm_not_duplicate: true } });
    P.asha2 = d.id; expect(d.id).not.toBe(a.id);
  });
  it("the person who created a profile cannot verify it; a second administrator can", async () => {
    expect(await code(h("alu_profile_decide_v1", U.office, { p_profile_id: P.asha, p_approve: true }))).toBe("42501");
    const own = await h("alu_profile_create_v1", U.pA, { p: { full_name: "Ravi Menon", passing_year: 2019, campus_id: C.main, email: "ravi.m@example.test" } });
    P.ravi = own.id;
    expect((await h("alu_profile_decide_v1", U.pA, { p_profile_id: own.id, p_approve: true })).denied).toBe("self_verification");
    expect((await h("alu_profile_decide_v1", U.pA2, { p_profile_id: own.id, p_approve: true })).status).toBe("verified");
    expect(await q(`select 1 from public.alu_audit where action = 'security.self_verification'`)).toHaveLength(1);
  });
  it("lists duplicates, merges one into the other without losing history, and never transfers consent", async () => {
    expect(JSON.stringify(await h("alu_profile_duplicates_v1", U.pA, { p_profile_id: P.asha }))).toContain(P.asha2);
    await h("alu_profile_decide_v1", U.pA2, { p_profile_id: P.asha2, p_approve: true });
    const m = await h("alu_profile_merge_v1", U.pA2, { p_keep_id: P.asha2, p_merge_id: P.asha, p_reason: "same person entered twice" });
    expect(m.id).toBe(P.asha2);
    const gone = (await q<Any>(`select membership_status, merged_into, email, phone from public.alumni_profiles where id = '${P.asha}'`))[0];
    expect(gone.membership_status).toBe("merged"); expect(gone.merged_into).toBe(P.asha2); expect(gone.email).toBeNull();
    expect(await code(h("alu_profile_merge_v1", U.pA2, { p_keep_id: P.asha2, p_merge_id: P.asha, p_reason: "again please" }))).toBe("P0409");
    expect(await code(h("alu_profile_merge_v1", U.pA2, { p_keep_id: P.asha2, p_merge_id: P.asha2, p_reason: "itself" }))).toBeTruthy();
  });
  it("a campus coordinator sees only their campus, and a profile of another campus is refused", async () => {
    const list = await h("alu_profiles_v1", ST.ncoord);
    expect(list.items.every((x: Any) => x.campus_id === C.north)).toBe(true);
    expect(await code(h("alu_profile_get_v1", ST.ncoord, { p_profile_id: P.s1 }))).toMatch(/42501|P0404/);
  });
  it("optimistic concurrency: a stale edit is refused", async () => {
    const cur = await h("alu_profile_get_v1", U.pA, { p_profile_id: P.ravi });
    await h("alu_profile_update_v1", U.pA, { p_profile_id: P.ravi, p: { programme: "Arts" }, p_expected_version: cur.version });
    expect(await code(h("alu_profile_update_v1", U.pA, { p_profile_id: P.ravi, p: { programme: "Law" }, p_expected_version: cur.version }))).toBe("P0409");
  });
  it("reading contact details is itself audited", async () => {
    await h("alu_profile_get_v1", U.pA, { p_profile_id: P.asha2 });
    expect((await q<Any>(`select count(*)::int n from public.alu_audit where action = 'profile.read_contact'`))[0]!.n).toBeGreaterThan(0);
  });
  it("archive can redact contact details and restore brings the profile back", async () => {
    const x = await h("alu_profile_create_v1", U.pA, { p: { full_name: "Temp Person", passing_year: 2010, campus_id: C.main, email: "t@example.test", phone: "+919000000000" } });
    await h("alu_profile_archive_v1", U.pA, { p_profile_id: x.id, p_reason: "asked to be removed", p_redact: true });
    expect((await q<Any>(`select membership_status, email, phone from public.alumni_profiles where id = '${x.id}'`))[0]).toMatchObject({ membership_status: "archived", email: null, phone: null });
    expect((await h("alu_profile_restore_v1", U.pA, { p_profile_id: x.id })).membership_status).toBe("active");
  });
});

describe("3 self-service: ownership comes from the account, never from the request", () => {
  it("links accounts to profiles; one account per profile", async () => {
    await h("alu_profile_link_user_v1", U.pA, { p_profile_id: P.s1, p_user_id: AL.a1 });
    await h("alu_profile_link_user_v1", U.pA, { p_profile_id: P.ravi, p_user_id: AL.a2 });
    await h("alu_profile_link_user_v1", U.pA, { p_profile_id: P.asha2, p_user_id: AL.a3 });
    P.pat = (await h("alu_profile_create_v1", U.pA, { p: { full_name: "Pending Pat", passing_year: 2017, campus_id: C.main, email: "pat@example.test" } })).id;
    await h("alu_profile_link_user_v1", U.pA, { p_profile_id: P.pat, p_user_id: AL.a4 });
    expect(await code(h("alu_profile_link_user_v1", U.pA, { p_profile_id: P.ravi, p_user_id: AL.a1 }))).toBe("23505");
  });
  it("an alumnus reads and edits only their own profile; the allowed-field list rejects everything else", async () => {
    expect((await h("alu_me_v1", AL.a1)).id).toBe(P.s1);
    await h("alu_me_update_v1", AL.a1, { p: { city: "Pune", occupation: "employed", email: "a1@example.test" } });
    for (const bad of [{ status: "verified" }, { passing_year: 1999 }, { user_id: AL.a2 }]) expect(await code(h("alu_me_update_v1", AL.a1, { p: bad }))).toBe("22023");
    expect(await code(h("alu_me_v1", AL.stranger))).toBe("42501");
  });
  it("a staff member with no alumni profile cannot use self-service", async () => {
    expect(await code(h("alu_me_v1", U.pA))).toBe("P0404");
  });
  it("privacy starts closed; consent changes are written to an append-only history", async () => {
    const me = await h("alu_me_v1", AL.a1);
    expect(me.privacy.directory_consent).toBe(false); expect(me.privacy.comms_consent).toBe(false);
    await h("alu_me_privacy_set_v1", AL.a1, { p: { directory_consent: true, show_graduation: true, comms_consent: true } });
    await h("alu_me_privacy_set_v1", AL.a1, { p: { directory_consent: false } });
    await h("alu_me_privacy_set_v1", AL.a1, { p: { directory_consent: true } });
    const rows = await q<Any>(`select purpose, granted from public.alu_consents where profile_id = '${P.s1}' order by occurred_at, id`);
    expect(rows.map((r) => `${r.purpose}:${r.granted}`).sort()).toEqual(["communications:true", "directory:false", "directory:true", "directory:true"]);
  });
  it("directory consent needs a verified profile", async () => {
    expect(await code(h("alu_me_privacy_set_v1", AL.a4, { p: { directory_consent: true } }))).toBe("42501");
  });
  it("consent history and the audit log cannot be edited or deleted", async () => {
    await expect(db.exec(`update public.alu_consents set granted = true`)).rejects.toThrow();
    await expect(db.exec(`delete from public.alu_consents`)).rejects.toThrow();
    await expect(db.exec(`delete from public.alu_audit`)).rejects.toThrow();
  });
  it("requests: verification, career update, achievement; each is the alumnus's own, replay-safe, and field-checked", async () => {
    const r = await h("alu_request_submit_v1", AL.a4, { p_kind: "verification", p: { note: "I studied here" }, p_idempotency_key: "req-verify-0001" });
    expect((await h("alu_request_submit_v1", AL.a4, { p_kind: "verification", p: { note: "I studied here" }, p_idempotency_key: "req-verify-0001" })).id).toBe(r.id);
    expect(await code(h("alu_request_submit_v1", AL.a1, { p_kind: "verification", p: {}, p_idempotency_key: "req-verify-0001" }))).toBe("P0409");
    expect(await code(h("alu_request_submit_v1", AL.a1, { p_kind: "career_update", p: { salary: "10 lakh" }, p_idempotency_key: "req-career-0001" }))).toBe("22023");
    expect(await code(h("alu_request_submit_v1", AL.a1, { p_kind: "achievement", p: { title: "x" }, p_idempotency_key: "req-ach-0001" }))).toBe("22023");
    P.ach = (await h("alu_request_submit_v1", AL.a1, { p_kind: "achievement", p: { title: "State chess champion", detail: "Won in 2025" }, p_idempotency_key: "req-ach-0002" })).id;
  });
  it("only someone with the verify duty decides a request; the owner cannot; a decision is final", async () => {
    expect(await code(h("alu_request_decide_v1", AL.a1, { p_request_id: P.ach, p_approve: true }))).toMatch(/42501|P0404/);
    expect((await h("alu_request_decide_v1", ST.coord, { p_request_id: P.ach, p_approve: true, p_publish: false })).status).toBe("approved");
    const stories = await h("alu_stories_v1", AL.a2); expect(stories.items ?? stories).toHaveLength(0);
    expect(await code(h("alu_request_decide_v1", ST.coord, { p_request_id: P.ach, p_approve: false, p_note: "changed my mind" }))).toBe("P0409");
  });
  it("the history view shows only the caller's own record", async () => {
    expect(JSON.stringify(await h("alu_me_history_v1", AL.a1))).not.toContain(P.ravi);
  });
});

describe("4 directory: consent-only, field by field, no contact details", () => {
  it("shows only verified, consenting alumni, and only the fields they chose", async () => {
    await h("alu_me_update_v1", AL.a1, { p: { email: "a1@example.test", phone: "+919111111111", organisation: "Acme" } });
    const dir = await h("alu_directory_v1", AL.a2); const items = dir.items ?? dir;
    const mine = items.find((x: Any) => x.id === P.s1);
    expect(mine).toBeTruthy();
    expect(mine.email).toBeUndefined(); expect(mine.phone).toBeUndefined(); expect(mine.organisation).toBeUndefined();
    expect(mine.passing_year).toBe(2024);
    expect(items.find((x: Any) => x.id === P.ravi)).toBeUndefined();
  });
  it("is closed to people without a verified alumni profile", async () => {
    expect(await code(h("alu_directory_v1", AL.a4))).toBe("42501");
    expect(await code(h("alu_directory_v1", U.parent))).toMatch(/42501|P0404/);
  });
  it("withdrawal removes the person immediately", async () => {
    await h("alu_me_privacy_set_v1", AL.a1, { p: { directory_consent: false } });
    expect(JSON.stringify(await h("alu_directory_v1", AL.a2))).not.toContain(P.s1);
    await h("alu_me_privacy_set_v1", AL.a1, { p: { directory_consent: true } });
  });
  it("the school-wide staff list carries no contact fields", async () => {
    expect(JSON.stringify(await h("alu_profiles_v1", U.pA))).not.toContain("a1@example.test");
  });
});

describe("5 groups and moderation", () => {
  it("approval-gated joining; a moderator decides; nobody approves their own request", async () => {
    const g = await h("alu_group_save_v1", ST.coord, { p: { code: "batch-2024", name: "Batch of 2024", kind: "batch", batch_year: 2024, join_policy: "approval" } });
    P.g = g.id;
    const j = await h("alu_group_join_v1", AL.a1, { p_group_id: g.id }); expect(j.status).toBe("requested");
    expect((await h("alu_group_join_v1", AL.a1, { p_group_id: g.id })).status).toBe("requested");
    expect(await code(h("alu_group_member_decide_v1", AL.a1, { p_member_id: j.id, p_approve: true }))).toBe("42501");
    expect((await h("alu_group_member_decide_v1", ST.mod, { p_member_id: j.id, p_approve: true })).status).toBe("active");
    const open = await h("alu_group_save_v1", ST.coord, { p: { code: "open-chat", name: "Open interest group", kind: "interest", join_policy: "open" } });
    expect((await h("alu_group_join_v1", AL.a2, { p_group_id: open.id })).status).toBe("active");
    expect((await h("alu_group_leave_v1", AL.a2, { p_group_id: open.id })).status).toBe("left");
  });
  it("an unverified alumnus cannot join; a non-member cannot read the roster", async () => {
    expect(await code(h("alu_group_join_v1", AL.a4, { p_group_id: P.g }))).toBe("42501");
    expect(await code(h("alu_group_members_v1", AL.a2, { p_group_id: P.g }))).toMatch(/42501|P0404/);
  });
  it("members never see each other's contact details", async () => {
    expect(JSON.stringify(await h("alu_group_members_v1", AL.a1, { p_group_id: P.g }))).not.toContain("a1@example.test");
  });
  it("staff can promote a member to moderator", async () => {
    expect((await h("alu_group_member_set_v1", ST.coord, { p_group_id: P.g, p_profile_id: P.s1, p_role: "moderator" })).role).toBe("moderator");
  });
});

describe("6 mentoring: explicit consent, contact only when both agree", () => {
  it("candidates need consent on both sides and never show contact details", async () => {
    await h("alu_me_update_v1", AL.a2, { p: { email: "ravi@example.test" } });
    await h("alu_mentoring_set_v1", AL.a1, { p: { can_mentor: true, consent_to_match: true, topics: ["Engineering"], share_contact_on_match: true } });
    await h("alu_mentoring_set_v1", AL.a2, { p: { seeks_mentor: true, consent_to_match: true, topics: ["Engineering"] } });
    const c = await h("alu_mentoring_candidates_v1", AL.a2, { p: { role: "mentor" } });
    expect(JSON.stringify(c)).toContain(P.s1); expect(JSON.stringify(c)).not.toContain("a1@example.test");
  });
  it("request, accept; the requester cannot accept; contact is withheld until both choose to share", async () => {
    const m = await h("alu_mentorship_request_v1", AL.a2, { p_target_profile_id: P.s1, p_topic: "Engineering", p_note: "Please guide me", p_idempotency_key: "ment-req-0001" });
    expect(m.status).toBe("requested"); P.m = m.id;
    expect((await h("alu_mentorship_request_v1", AL.a2, { p_target_profile_id: P.s1, p_topic: "Engineering", p_note: "Please guide me", p_idempotency_key: "ment-req-0001" })).id).toBe(m.id);
    expect(await code(h("alu_mentorship_respond_v1", AL.a2, { p_mentorship_id: m.id, p_accept: true }))).toMatch(/42501|P0404/);
    expect((await h("alu_mentorship_respond_v1", AL.a1, { p_mentorship_id: m.id, p_accept: true, p_share_contact: true })).status).toBe("active");
    expect(JSON.stringify(await h("alu_mentorship_get_v1", AL.a2, { p_mentorship_id: m.id }))).not.toContain("a1@example.test");
  });
  it("a stranger cannot read or log into somebody else's mentorship; the mentor logs a session", async () => {
    expect(await code(h("alu_mentorship_get_v1", AL.a3, { p_mentorship_id: P.m }))).toMatch(/42501|P0404/);
    expect(await code(h("alu_mentor_session_log_v1", AL.a3, { p_mentorship_id: P.m, p: { held_on: TODAY, minutes: 30 } }))).toMatch(/42501|P0404/);
    expect((await h("alu_mentor_session_log_v1", AL.a1, { p_mentorship_id: P.m, p: { held_on: TODAY, minutes: 30, notes: "intro" } })).minutes).toBe(30);
    expect((await h("alu_mentorship_end_v1", AL.a1, { p_mentorship_id: P.m, p_outcome: "achieved" })).status).toBe("completed");
  });
  it("staff see mentoring numbers, not the notes", async () => {
    expect(JSON.stringify(await h("alu_report_v1", ST.coord, { p_kind: "mentoring" }))).not.toContain("intro");
  });
});

describe("7 volunteering and events (M33 side; M24 has no alumni participant contract)", () => {
  it("opportunities: signup, capacity, decision, hours", async () => {
    const o = await h("alu_opportunity_save_v1", ST.evt, { p: { title: "Career day talk", kind: "career_day", starts_on: "2027-02-01", capacity: 1 } });
    const s = await h("alu_signup_v1", AL.a1, { p_opportunity_id: o.id }); expect(s.status).toBe("registered");
    expect(await code(h("alu_signup_v1", AL.a2, { p_opportunity_id: o.id }))).toBe("P0409");
    expect(await code(h("alu_signup_decide_v1", AL.a1, { p_signup_id: s.id, p_status: "approved" }))).toBe("42501");
    expect((await h("alu_signup_decide_v1", ST.evt, { p_signup_id: s.id, p_status: "approved" })).status).toBe("approved");
    expect(Number((await h("alu_signup_decide_v1", ST.evt, { p_signup_id: s.id, p_status: "completed", p_hours: 3 })).hours)).toBe(3);
    expect(await code(h("alu_signups_v1", AL.a1, { p_opportunity_id: o.id }))).toBe("42501");
  });
  it("a proposed reunion needs a staff approval; capacity, guests and the waitlist hold", async () => {
    const e = await h("alu_event_propose_v1", AL.a1, { p: { title: "Class of 2024 reunion", kind: "reunion", starts_at: "2027-03-01T10:00:00Z", capacity: 2, max_guests: 1, campus_id: C.main } });
    expect(e.status).toBe("proposed"); P.e = e.id;
    expect(await code(h("alu_event_decide_v1", AL.a1, { p_event_id: e.id, p_approve: true }))).toBe("42501");
    expect((await h("alu_event_decide_v1", ST.evt, { p_event_id: e.id, p_approve: true })).status).toBe("open");
    const body = { p_event_id: e.id, p: { status: "going", guest_count: 1, guests: [{ name: "Guest One" }] }, p_idempotency_key: "rsvp-key-0001" };
    const r1 = await h("alu_rsvp_v1", AL.a1, body); expect(r1.status).toBe("going");
    expect((await h("alu_rsvp_v1", AL.a1, body)).id).toBe(r1.id);
    expect((await h("alu_rsvp_v1", AL.a2, { p_event_id: e.id, p: { status: "going" }, p_idempotency_key: "rsvp-key-0002" })).status).toBe("waitlist");
    expect(await code(h("alu_rsvp_v1", AL.a2, { p_event_id: e.id, p: { status: "going", guest_count: 2 }, p_idempotency_key: "rsvp-key-0003" }))).toBeTruthy();
    await h("alu_rsvp_cancel_v1", AL.a1, { p_event_id: e.id });
    expect((await q<Any>(`select status from public.alu_rsvps where profile_id = '${P.ravi}' and event_id = '${e.id}'`))[0]!.status).toBe("going");
    expect(await code(h("alu_rsvps_v1", AL.a1, { p_event_id: e.id }))).toBe("42501");
    await db.exec(`update public.alu_events set starts_at = now() - interval '1 hour' where id = '${e.id}'`);
    expect((await h("alu_attend_mark_v1", ST.evt, { p_event_id: e.id, p_profile_id: P.ravi, p_attended: true })).attended).toBe(true);
  });
  it("an unverified alumnus cannot RSVP", async () => {
    expect(await code(h("alu_rsvp_v1", AL.a4, { p_event_id: P.e, p: { status: "going" }, p_idempotency_key: "rsvp-key-0009" }))).toBe("42501");
  });
});

describe("8 fundraising: a pledge is not money, and a contribution counts only after a different person confirms it", () => {
  let camp: string, ct: string, pl: string;
  it("a campaign needs approval from someone other than its creator, and its terms are frozen once approved", async () => {
    const c = await h("alu_campaign_save_v1", U.pA, { p: { code: "scholarship-2027", title: "Scholarship fund 2027", category: "scholarship", restriction: "restricted", goal_paise: 5_000_000, starts_on: "2026-12-01", ends_on: "2027-06-30" } });
    camp = c.id; expect(c.status).toBe("draft");
    expect((await h("alu_campaign_submit_v1", U.pA, { p_campaign_id: camp })).status).toBe("pending_approval");
    expect((await h("alu_campaign_decide_v1", U.pA, { p_campaign_id: camp, p_approve: true })).denied).toBe("self_approval");
    expect(await code(h("alu_campaign_decide_v1", ST.fund, { p_campaign_id: camp, p_approve: true }))).toBe("42501");
    expect(await code(h("alu_campaign_decide_v1", ST.coord, { p_campaign_id: camp, p_approve: true }))).toBe("42501");
    expect((await h("alu_campaign_decide_v1", U.pA2, { p_campaign_id: camp, p_approve: true })).status).toBe("approved");
    expect(await code(h("alu_campaign_save_v1", ST.fund, { p: { id: camp, goal_paise: 9_000_000 } }))).toBe("P0409");
    expect(await code(h("alu_pledge_create_v1", AL.a1, { p: { campaign_id: camp, amount_paise: 100000, idempotency_key: "pledge-key-0001" } }))).toBe("P0404");
    expect((await h("alu_campaign_publish_v1", ST.fund, { p_campaign_id: camp })).status).toBe("published");
  });
  it("a pledge is a commitment: it never adds to the received total", async () => {
    const body = { p: { campaign_id: camp, amount_paise: 200000, frequency: "monthly", installments: 4, idempotency_key: "pledge-key-0001" } };
    const p = await h("alu_pledge_create_v1", AL.a1, body);
    pl = p.id; expect(p.status).toBe("pledged"); expect(p.note).toMatch(/not a payment/i);
    expect((await h("alu_pledge_create_v1", AL.a1, body)).id).toBe(pl);
    expect(await code(h("alu_pledge_create_v1", AL.a2, { p: { campaign_id: camp, amount_paise: 200000, idempotency_key: "pledge-key-0001" } }))).toBe("P0409");
    const g = await h("alu_campaign_get_v1", ST.fund, { p_campaign_id: camp });
    expect(g.progress.pledged_paise).toBe(800000); expect(g.progress.received_paise).toBe(0);
  });
  it("a reported payment is not received until a different finance person confirms it", async () => {
    const k = await h("alu_contribution_record_v1", AL.a1, { p: { campaign_id: camp, pledge_id: pl, amount_paise: 200000, method: "bank_transfer", reference: "UTR12345678", received_on: "2026-12-10", idempotency_key: "contrib-key-0001" } });
    ct = k.id; expect(k.state).toBe("reported");
    const g = await h("alu_campaign_get_v1", ST.fund, { p_campaign_id: camp });
    expect(g.progress.received_paise).toBe(0); expect(g.progress.reported_unverified_paise).toBe(200000);
    expect(await code(h("alu_contribution_decide_v1", ST.fund, { p_contribution_id: ct, p_approve: true }))).toBe("42501");
    expect(await code(h("alu_contribution_decide_v1", AL.a1, { p_contribution_id: ct, p_approve: true }))).toBe("42501");
    expect(await code(h("alu_contribution_record_v1", AL.a1, { p: { campaign_id: camp, amount_paise: 100000, method: "bitcoin", reference: "UTR12345678", received_on: "2026-12-10", idempotency_key: "contrib-key-0002" } }))).toBe("23514");
    expect(await code(h("alu_contribution_record_v1", AL.a1, { p: { campaign_id: camp, amount_paise: 100000, method: "cash", reference: "4111 1111 1111 1111", received_on: "2026-12-10", idempotency_key: "contrib-key-0003" } }))).toBe("23514");
    expect(await code(h("alu_contribution_record_v1", AL.a1, { p: { campaign_id: camp, amount_paise: 100000, method: "cash", reference: "CASH-0001", received_on: "2099-01-01", idempotency_key: "contrib-key-0004" } }))).toBe("22023");
  });
  it("the person who recorded a payment cannot confirm it; an accountant can; once decided it is final", async () => {
    const donor = (await q<Any>(`select id from public.alu_donors limit 1`))[0].id;
    const rec = await h("alu_contribution_record_v1", U.acct, { p: { campaign_id: camp, donor_id: donor, amount_paise: 50000, method: "cash", reference: "CASH-0002", received_on: "2026-12-11", idempotency_key: "contrib-key-0005" } });
    expect((await h("alu_contribution_decide_v1", U.acct, { p_contribution_id: rec.id, p_approve: true })).denied).toBe("self_verification");
    expect((await h("alu_contribution_decide_v1", U.acct, { p_contribution_id: ct, p_approve: true })).state).toBe("verified");
    expect(await code(h("alu_contribution_decide_v1", U.pA, { p_contribution_id: ct, p_approve: false, p_note: "oops" }))).toBe("P0409");
    expect((await h("alu_campaign_get_v1", ST.fund, { p_campaign_id: camp })).progress.received_paise).toBe(200000);
    await expect(db.exec(`update public.alu_contributions set amount_paise = 1 where id = '${ct}'`)).rejects.toThrow();
  });
  it("the donor's own recognition choice hides them from other alumni, who also see no pledged total", async () => {
    await h("alu_donor_set_v1", AL.a1, { p: { recognition: "anonymous" } });
    const alumView = await h("alu_campaign_get_v1", AL.a2, { p_campaign_id: camp });
    expect(JSON.stringify(alumView)).not.toContain("Synthetic");
    expect(alumView.progress.pledged_paise).toBeUndefined(); expect(alumView.progress.received_paise).toBeDefined();
  });
  it("a reversal is recorded, not deleted, and takes the amount out of received", async () => {
    expect(await code(h("alu_contribution_reverse_v1", ST.fund, { p_contribution_id: ct, p_reason: "bank returned it" }))).toBe("42501");
    expect((await h("alu_contribution_reverse_v1", U.acct, { p_contribution_id: ct, p_reason: "bank returned it" })).state).toBe("reversed");
    expect((await h("alu_campaign_get_v1", ST.fund, { p_campaign_id: camp })).progress.received_paise).toBe(0);
  });
  it("cancelling a pledge needs a reason and the owner or a contributions duty", async () => {
    expect(await code(h("alu_pledge_cancel_v1", AL.a2, { p_pledge_id: pl, p_reason: "not mine" }))).toBe("P0404");
    expect((await h("alu_pledge_cancel_v1", AL.a1, { p_pledge_id: pl, p_reason: "changed plans" })).status).toBe("cancelled");
  });
  it("organisation donors are entered by staff only", async () => {
    expect(await code(h("alu_donor_save_v1", AL.a1, { p: { org_name: "Acme Trust" } }))).toBe("42501");
    expect((await h("alu_donor_save_v1", ST.fund, { p: { org_name: "Acme Trust", recognition: "named" } })).kind).toBe("organisation");
  });
  it("a campaign with reported money cannot be cancelled, only closed", async () => {
    expect(await code(h("alu_campaign_close_v1", ST.fund, { p_campaign_id: camp, p_status: "cancelled", p_reason: "no longer needed" }))).toBeTruthy();
    expect((await h("alu_campaign_close_v1", ST.fund, { p_campaign_id: camp, p_status: "closed", p_reason: "target reached" })).status).toBe("closed");
  });
});

describe("9 documents (M25 owns files) and announcements (M18 owns delivery)", () => {
  it("an acknowledgement can only be attached to a confirmed contribution", async () => {
    const camp = (await q<Any>(`select id from public.alu_campaigns limit 1`))[0].id;
    const ctr = (await q<Any>(`select id from public.alu_contributions where state = 'reversed' limit 1`))[0].id;
    const doc = (await q<Any>(`insert into public.documents (tenant_id, title, category, created_by) values ('${A}', 'Thank you letter', 'certificate', '${ST.fund}') returning id`))[0].id;
    expect(await code(h("alu_document_link_v1", U.pA, { p_ref_type: "contribution", p_ref_id: ctr, p_document_id: doc, p_kind: "acknowledgement" }))).toBe("P0409");
    const link = await h("alu_document_link_v1", ST.fund, { p_ref_type: "campaign", p_ref_id: camp, p_document_id: doc, p_kind: "campaign_doc" });
    expect(link.kind).toBe("campaign_doc");
    expect(await code(h("alu_document_link_v1", ST.fund, { p_ref_type: "campaign", p_ref_id: camp, p_document_id: "00000000-0000-4000-8000-00000000dead", p_kind: "campaign_doc" }))).toBe("P0404");
    expect(await code(h("alu_document_link_v1", ST.coord, { p_ref_type: "campaign", p_ref_id: camp, p_document_id: doc, p_kind: "campaign_doc" }))).toBe("42501");
    expect(await h("alu_documents_v1", ST.fund, { p_ref_type: "campaign", p_ref_id: camp })).toHaveLength(1);
    await h("alu_document_unlink_v1", ST.fund, { p_link_id: link.id });
  });
  it("announcements reach only verified, consenting alumni with an account, and say queued, never delivered", async () => {
    const body = { p: { kind: "newsletter", audience: "all", title: "Winter newsletter", body: "Hello alumni", idempotency_key: "announce-key-0001" } };
    const r = await h("alu_announce_v1", ST.coord, body);
    expect(r.queued_in_app).toBeGreaterThanOrEqual(1);
    expect(JSON.stringify(r)).not.toMatch(/"delivered"/);
    expect((await h("alu_announce_v1", ST.coord, body)).replayed).toBe(true);
    expect(await code(h("alu_announce_v1", AL.a1, { p: { kind: "newsletter", audience: "all", title: "Spam", body: "Spam spam", idempotency_key: "announce-key-0002" } }))).toBe("42501");
    await h("alu_me_privacy_set_v1", AL.a1, { p: { comms_consent: false } });
    const r2 = await h("alu_announce_v1", ST.coord, { p: { kind: "reminder", audience: "all", title: "Reminder", body: "Please RSVP", idempotency_key: "announce-key-0003" } });
    expect(r2.skipped_no_consent).toBeGreaterThanOrEqual(1);
  });
  it("a campus coordinator cannot address alumni of other campuses", async () => {
    const r = await h("alu_announce_v1", ST.ncoord, { p: { kind: "newsletter", audience: "all", title: "North news", body: "North only", idempotency_key: "announce-key-0004" } });
    expect(r.queued_in_app).toBe(0);
  });
});

describe("10 reports, dashboard, export, audit", () => {
  it("reports are scoped to the caller's campuses and need the report duty", async () => {
    expect(await code(h("alu_report_v1", AL.a1, { p_kind: "alumni_by_year" }))).toBe("42501");
    const sum = (r: Any) => r.data.reduce((s: number, x: Any) => s + Number(x.total), 0);
    expect(sum(await h("alu_report_v1", ST.ncoord, { p_kind: "alumni_by_year" }))).toBeLessThan(sum(await h("alu_report_v1", U.pA, { p_kind: "alumni_by_year" })));
    expect(await code(h("alu_report_v1", ST.ncoord, { p_kind: "alumni_by_year", p: { campus_id: C.main } }))).toBe("42501");
    for (const k of ["alumni_by_campus", "alumni_by_programme", "verification", "groups", "events", "volunteering", "mentoring", "campaigns", "campaign_performance", "donor_participation", "achievements"]) expect((await h("alu_report_v1", U.pA, { p_kind: k })).kind).toBe(k);
    expect(await code(h("alu_report_v1", U.pA, { p_kind: "nope" }))).toBe("22023");
  });
  it("campaign reports keep pledged, reported and received apart and carry no donor names", async () => {
    const r = await h("alu_report_v1", ST.aud, { p_kind: "campaign_performance" });
    expect(JSON.stringify(r)).not.toContain("Synthetic");
    for (const k of ["received_paise", "pledged_paise", "reported_unverified_paise"]) expect(r.data.rows[0]).toHaveProperty(k);
  });
  it("the dashboard counts what the caller may see", async () => {
    expect((await h("alu_dashboard_v1", U.pA)).alumni.total).toBeGreaterThan(0);
    expect(await code(h("alu_dashboard_v1", U.teacher))).toBe("42501");
  });
  it("exports need the export duty; contact details only for consenting verified alumni; every export is audited", async () => {
    expect(await code(h("alu_export_v1", U.acct, { p_kind: "alumni" }))).toBe("42501");
    expect(await code(h("alu_export_v1", ST.aud, { p_kind: "alumni" }))).toBe("42501");
    const ex = await h("alu_export_v1", U.pA, { p_kind: "alumni" });
    expect(ex.row_count).toBeGreaterThan(0);
    expect(ex.rows.filter((r: Any) => (r.email || r.phone) && r.status !== "verified")).toHaveLength(0);
    expect(JSON.stringify(ex.rows.find((r: Any) => r.id === P.s1))).not.toContain("a1@example.test");
    expect((await q<Any>(`select count(*)::int n from public.alu_audit where action = 'export.alumni'`))[0]!.n).toBeGreaterThan(0);
    const camp = (await q<Any>(`select id from public.alu_campaigns limit 1`))[0].id;
    expect((await h("alu_export_v1", U.pA, { p_kind: "contributions", p: { campaign_id: camp } })).note).toMatch(/verified/);
    expect(await code(h("alu_export_v1", ST.ncoord, { p_kind: "alumni", p: { campus_id: C.main } }))).toBe("42501");
  });
  it("the audit log is readable only by the audit duty, and another school sees none of it", async () => {
    expect(await code(h("alu_audit_v1", ST.coord))).toBe("42501");
    expect((await h("alu_audit_v1", ST.aud, { p: { limit: 50 } })).length).toBeGreaterThan(0);
    expect((await h("alu_audit_v1", U.pB, {}, B)).filter((r: Any) => r.action !== "audit.read")).toHaveLength(0);
  });
});

describe("11 school isolation and database boundaries", () => {
  it("another school's staff cannot read or change this school's alumni data by id", async () => {
    expect(await code(h("alu_profile_get_v1", U.pB, { p_profile_id: P.s1 }, B))).toMatch(/42501|P0404/);
    expect(await code(h("alu_contribution_decide_v1", U.pB, { p_contribution_id: "00000000-0000-4000-8000-000000000001", p_approve: true }, B))).toMatch(/42501|P0404/);
    expect(await code(h("alu_me_v1", AL.a1, {}, B))).toBe("42501");
  });
  it("the sweep is idempotent", async () => {
    expect(await call<Any>(rpc, "alu_sweep_v1", {})).toHaveProperty("campaigns_closed");
    expect(await call<Any>(rpc, "alu_sweep_v1", {})).toMatchObject({ campaigns_closed: 0 });
  });
  it("every alu table is tenant-scoped with forced row-level security, and no alu function is open to anon or signed-in users", async () => {
    const t = await q<Any>(`select c.relname, c.relrowsecurity, c.relforcerowsecurity from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relname like 'alu\\_%' and c.relkind = 'r'`);
    expect(t.length).toBe(19);
    for (const r of t) { expect(r.relrowsecurity).toBe(true); expect(r.relforcerowsecurity).toBe(true); }
    expect(await q<Any>(`select p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname in ('public', 'private') and p.proname like 'alu\\_%' and (has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('authenticated', p.oid, 'execute'))`)).toEqual([]);
    expect(await q<Any>(`select p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname like 'alu\\_%' and not p.prosecdef`)).toEqual([]);
  });
  it("no card, CVV or UPI handle is stored anywhere in the alumni tables", async () => {
    expect(await q<Any>(`select column_name from information_schema.columns where table_schema = 'public' and table_name like 'alu\\_%' and column_name ~* '(card|cvv|upi|vpa|account_no|ifsc)'`)).toEqual([]);
  });
});
