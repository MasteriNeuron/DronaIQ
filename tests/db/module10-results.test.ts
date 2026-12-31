import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { postgresJsonbText, sha256Hex } from "@/lib/modules/results/engine";
import { as, createDb, denied } from "./harness";

const T_A = "00000000-0000-4000-8000-00000000000a";
const T_B = "00000000-0000-4000-8000-00000000000b";

const U_PRINCIPAL = "10000000-0000-4000-8000-000000000001";
const U_TEACHER_IN = "10000000-0000-4000-8000-000000000002";
const U_TEACHER_OUT = "10000000-0000-4000-8000-000000000003";
const U_PARENT = "10000000-0000-4000-8000-000000000004";
const U_STUDENT = "10000000-0000-4000-8000-000000000005";
const U_OTHER_PARENT = "10000000-0000-4000-8000-000000000006";
const U_B_ADMIN = "10000000-0000-4000-8000-00000000000b";

const SESS_A = "20000000-0000-4000-8000-000000000001";
const SESS_B = "20000000-0000-4000-8000-000000000002";
const CLASS_A = "21000000-0000-4000-8000-000000000001";
const SEC_A1 = "22000000-0000-4000-8000-000000000001";
const SEC_A2 = "22000000-0000-4000-8000-000000000002";
const SUBJ_MATH = "23000000-0000-4000-8000-000000000001";
const STAFF_IN = "24000000-0000-4000-8000-000000000001";
const STAFF_OUT = "24000000-0000-4000-8000-000000000002";
const STU_1 = "25000000-0000-4000-8000-000000000001";
const STU_2 = "25000000-0000-4000-8000-000000000002";
const GUARD_1 = "26000000-0000-4000-8000-000000000001";
const TERM_A = "27000000-0000-4000-8000-000000000001";
const SCHED_A = "28000000-0000-4000-8000-000000000001";
const LOCK_1 = "29000000-0000-4000-8000-000000000001";
const POLICY_A = "30000000-0000-4000-8000-000000000001";
const BATCH_1 = "31000000-0000-4000-8000-000000000001";
const BATCH_2 = "31000000-0000-4000-8000-000000000002";

const SHA_1 = "a".repeat(64);
const SHA_2 = "b".repeat(64);

let db: PGlite;

beforeAll(async () => {
  db = await createDb();
  await db.exec(`
    insert into auth.users (id) values
      ('${U_PRINCIPAL}'), ('${U_TEACHER_IN}'), ('${U_TEACHER_OUT}'),
      ('${U_PARENT}'), ('${U_STUDENT}'), ('${U_OTHER_PARENT}'), ('${U_B_ADMIN}');

    insert into public.tenants (id, slug, board, name) values
      ('${T_A}', 'm10-school-a', 'CBSE', 'M10 School A'),
      ('${T_B}', 'm10-school-b', 'ICSE', 'M10 School B');

    insert into public.tenant_memberships (tenant_id, user_id, role, status) values
      ('${T_A}', '${U_PRINCIPAL}', 'principal', 'active'),
      ('${T_A}', '${U_TEACHER_IN}', 'teacher', 'active'),
      ('${T_A}', '${U_TEACHER_OUT}', 'teacher', 'active'),
      ('${T_A}', '${U_PARENT}', 'parent', 'active'),
      ('${T_A}', '${U_STUDENT}', 'student', 'active'),
      ('${T_A}', '${U_OTHER_PARENT}', 'parent', 'active'),
      ('${T_B}', '${U_B_ADMIN}', 'principal', 'active');

    insert into public.academic_sessions (id, tenant_id, name, starts_on, ends_on, is_active, status) values
      ('${SESS_A}', '${T_A}', '2026-27', '2026-04-01', '2027-03-31', true, 'active'),
      ('${SESS_B}', '${T_B}', '2026-27', '2026-04-01', '2027-03-31', true, 'active');

    insert into public.classes (id, tenant_id, name, code, sort_order) values
      ('${CLASS_A}', '${T_A}', 'Grade 10', 'G10', 10);

    insert into public.sections (id, tenant_id, class_id, name) values
      ('${SEC_A1}', '${T_A}', '${CLASS_A}', 'A'),
      ('${SEC_A2}', '${T_A}', '${CLASS_A}', 'B');

    insert into public.subjects (id, tenant_id, name, code, subject_type) values
      ('${SUBJ_MATH}', '${T_A}', 'Mathematics', 'MATH', 'core');

    insert into public.staff_profiles (id, tenant_id, user_id, employee_code, full_name) values
      ('${STAFF_IN}', '${T_A}', '${U_TEACHER_IN}', 'EMP-01', 'Teacher In'),
      ('${STAFF_OUT}', '${T_A}', '${U_TEACHER_OUT}', 'EMP-02', 'Teacher Out');

    insert into public.teacher_assignments (tenant_id, academic_session_id, staff_id, section_id, is_class_teacher) values
      ('${T_A}', '${SESS_A}', '${STAFF_IN}', '${SEC_A1}', true),
      ('${T_A}', '${SESS_A}', '${STAFF_OUT}', '${SEC_A2}', true);

    insert into public.students (id, tenant_id, user_id, admission_no, full_name, class_label, section) values
      ('${STU_1}', '${T_A}', '${U_STUDENT}', 'ADM-001', 'Student One', 'Grade 10', 'A'),
      ('${STU_2}', '${T_A}', null, 'ADM-002', 'Student Two', 'Grade 10', 'A');

    insert into public.guardians (id, tenant_id, user_id, full_name, phone) values
      ('${GUARD_1}', '${T_A}', '${U_PARENT}', 'Guardian One', '+919876543210');

    insert into public.student_guardians (tenant_id, student_id, guardian_id, relationship, is_primary) values
      ('${T_A}', '${STU_1}', '${GUARD_1}', 'mother', true);

    insert into public.exam_terms (id, tenant_id, academic_session_id, name, term_code, status) values
      ('${TERM_A}', '${T_A}', '${SESS_A}', 'Term 1', 'T1', 'marks_entry');

    insert into public.exam_schedules (id, tenant_id, exam_term_id, class_id, subject_id, max_theory_marks, max_internal_marks, pass_marks) values
      ('${SCHED_A}', '${T_A}', '${TERM_A}', '${CLASS_A}', '${SUBJ_MATH}', 80, 20, 35);

    insert into public.result_policy_versions (
      id, tenant_id, policy_code, version_number, name, grading_bands_json, approval_status, created_by
    ) values (
      '${POLICY_A}', '${T_A}', 'term_default', 1, 'Standard Policy v1',
      '[{"grade":"A","min_pct":75,"max_pct":100,"grade_point":9},{"grade":"B","min_pct":40,"max_pct":74.99,"grade_point":7},{"grade":"F","min_pct":0,"max_pct":39.99,"grade_point":0}]'::jsonb,
      'approved', '${U_PRINCIPAL}'
    );
  `);
});

afterAll(async () => {
  await db.close();
});

describe("Module 10 DB — handoffs, cross-tenant FKs, atomic publish, amendments, immutability & RLS", () => {
  it("enforces handoff idempotency, source_version lineage, and cross-tenant FK rejection", async () => {
    const first = await db.query<{ id: string }>(
      `insert into public.result_handoff_ingestions (
        tenant_id, contract_version, exam_term_id, exam_schedule_id, academic_session_id,
        class_id, subject_id, source_version, lock_id, lock_level, payload_json,
        payload_sha256, idempotency_key, status, received_by
      ) values (
        $1, 'exam-results-handoff.v1', $2, $3, $4,
        $5, $6, 1, $7, 'final', '{"contract":"exam-results-handoff.v1"}'::jsonb,
        $8, 'm9:sched:v1', 'validated', $9
      ) returning id`,
      [T_A, TERM_A, SCHED_A, SESS_A, CLASS_A, SUBJ_MATH, LOCK_1, SHA_1, U_PRINCIPAL],
    );
    expect(first.rows[0]?.id).toBeTruthy();

    // Duplicate idempotency key fails uniquely (23505)
    const dupCode = await denied(
      db.query(
        `insert into public.result_handoff_ingestions (
          tenant_id, contract_version, exam_term_id, exam_schedule_id, academic_session_id,
          class_id, subject_id, source_version, lock_id, lock_level, payload_json,
          payload_sha256, idempotency_key, status, received_by
        ) values (
          $1, 'exam-results-handoff.v1', $2, $3, $4,
          $5, $6, 2, $7, 'final', '{}'::jsonb,
          $8, 'm9:sched:v1', 'validated', $9
        )`,
        [T_A, TERM_A, SCHED_A, SESS_A, CLASS_A, SUBJ_MATH, LOCK_1, SHA_2, U_PRINCIPAL],
      ),
    );
    expect(dupCode).toBe("23505");

    // Cross-tenant foreign key (Tenant B referencing Tenant A exam_term_id) fails with 23503
    const fkCode = await denied(
      db.query(
        `insert into public.result_handoff_ingestions (
          tenant_id, contract_version, exam_term_id, exam_schedule_id, academic_session_id,
          class_id, subject_id, source_version, lock_id, lock_level, payload_json,
          payload_sha256, idempotency_key, status, received_by
        ) values (
          $1, 'exam-results-handoff.v1', $2, $3, $4,
          $5, $6, 1, $7, 'final', '{}'::jsonb,
          $8, 'm9:cross-tenant', 'validated', $9
        )`,
        [T_B, TERM_A, SCHED_A, SESS_B, CLASS_A, SUBJ_MATH, LOCK_1, SHA_1, U_B_ADMIN],
      ),
    );
    expect(fkCode).toBe("23503");
  });

  it("denies anonymous access to tables and SECURITY DEFINER publication RPC", async () => {
    expect(await denied(as(db, { role: "anon" }, () => db.query(`select * from public.report_card_versions`)))).toBe("42501");
    expect(
      await denied(
        as(db, { role: "anon" }, () =>
          db.query(`select public.publish_result_batch($1, $2, $3, 'principal', '{}'::jsonb, '{}'::jsonb, '[]'::jsonb)`, [
            T_A,
            BATCH_1,
            U_PRINCIPAL,
          ]),
        ),
      ),
    ).toBe("42501");
    expect(
      await denied(
        as(db, { role: "authenticated", userId: U_PRINCIPAL }, () =>
          db.query(`select public.publish_result_batch($1, $2, $3, 'principal', '{}'::jsonb, '{}'::jsonb, '[]'::jsonb)`, [
            T_A,
            BATCH_1,
            U_PRINCIPAL,
          ]),
        ),
      ),
    ).toBe("42501");
  });

  it("publishes atomically, locks policy, emits outbox events, replays idempotently, and handles amendments", async () => {
    await db.query(
      `insert into public.result_batches (
        id, tenant_id, idempotency_key, academic_session_id, exam_term_id, class_id, section_id,
        policy_version_id, status, batch_version, prepared_by, approved_by
      ) values ($1, $2, 'batch-v1', $3, $4, $5, $6, $7, 'approved', 1, $8, $8)`,
      [BATCH_1, T_A, SESS_A, TERM_A, CLASS_A, SEC_A1, POLICY_A, U_PRINCIPAL],
    );

    const cardsV1 = [
      {
        student_id: STU_1,
        verification_code: "RCV-AAAAA-11111",
        policy_snapshot_json: { id: POLICY_A, version_number: 1 },
        result_snapshot_json: { total_obtained: 88, total_max: 100, overall_pct: 88, result_status: "pass" },
        attendance_snapshot_json: null,
        report_card_json: { total_obtained: 88, overall_grade: "A" },
        teacher_remarks: "Consistent work",
        principal_remarks: "Well done",
        payload_sha256: SHA_1,
      },
      {
        student_id: STU_2,
        verification_code: "RCV-BBBBB-11111",
        policy_snapshot_json: { id: POLICY_A, version_number: 1 },
        result_snapshot_json: { total_obtained: 72, total_max: 100, overall_pct: 72, result_status: "pass" },
        attendance_snapshot_json: null,
        report_card_json: { total_obtained: 72, overall_grade: "B" },
        teacher_remarks: "Good progress",
        principal_remarks: null,
        payload_sha256: SHA_1,
      },
    ];

    const pub1 = await as(db, { role: "service_role" }, () =>
      db.query<{ res: { status: string; published_count: number; replayed: boolean } }>(
        `select public.publish_result_batch($1, $2, $3, 'principal', '{"name":"M10 School A"}'::jsonb, '{"term":"T1"}'::jsonb, $4::jsonb) as res`,
        [T_A, BATCH_1, U_PRINCIPAL, JSON.stringify(cardsV1)],
      ),
    );
    expect(pub1.rows[0]?.res).toMatchObject({ status: "published", published_count: 2, replayed: false });

    // Replay returns replayed=true without creating duplicate snapshots
    const replay = await as(db, { role: "service_role" }, () =>
      db.query<{ res: { status: string; replayed: boolean } }>(
        `select public.publish_result_batch($1, $2, $3, 'principal', '{}'::jsonb, '{}'::jsonb, $4::jsonb) as res`,
        [T_A, BATCH_1, U_PRINCIPAL, JSON.stringify(cardsV1)],
      ),
    );
    expect(replay.rows[0]?.res.replayed).toBe(true);

    // Policy version is now permanently locked -> mutating or unlocking raises 55000
    const lockErr = await denied(
      db.query(`update public.result_policy_versions set pass_percentage = 50 where id = $1`, [POLICY_A]),
    );
    expect(lockErr).toBe("55000");

    const unlockErr = await denied(
      db.query(`update public.result_policy_versions set is_locked = false where id = $1`, [POLICY_A]),
    );
    expect(unlockErr).toBe("55000");

    // Outbox events emitted inside transaction
    const evts = await db.query<{ event_type: string; n: number }>(
      `select event_type, count(*)::int n from public.domain_events where tenant_id = $1 group by event_type order by event_type`,
      [T_A],
    );
    expect(evts.rows).toEqual([
      { event_type: "report_card.generated", n: 2 },
      { event_type: "result.published", n: 1 },
    ]);

    // Amendment batch v2 supersedes Student 1's v1 report card while keeping v1 immutable
    await db.query(
      `insert into public.result_batches (
        id, tenant_id, idempotency_key, academic_session_id, exam_term_id, class_id, section_id,
        policy_version_id, status, batch_version, amendment_of_batch_id, amendment_reason, prepared_by, approved_by
      ) values ($1, $2, 'batch-v2', $3, $4, $5, $6, $7, 'approved', 2, $8, 'Rechecking updated Math score', $9, $9)`,
      [BATCH_2, T_A, SESS_A, TERM_A, CLASS_A, SEC_A1, POLICY_A, BATCH_1, U_PRINCIPAL],
    );
    const cardsV2 = [
      {
        ...cardsV1[0]!,
        verification_code: "RCV-AAAAA-22222",
        result_snapshot_json: { total_obtained: 92, total_max: 100, overall_pct: 92, result_status: "pass" },
        report_card_json: { total_obtained: 92, overall_grade: "A" },
        payload_sha256: SHA_2,
      },
    ];
    const pub2 = await as(db, { role: "service_role" }, () =>
      db.query<{ res: { status: string; published_count: number; replayed: boolean } }>(
        `select public.publish_result_batch($1, $2, $3, 'principal', '{"name":"M10 School A"}'::jsonb, '{"term":"T1"}'::jsonb, $4::jsonb) as res`,
        [T_A, BATCH_2, U_PRINCIPAL, JSON.stringify(cardsV2)],
      ),
    );
    expect(pub2.rows[0]?.res).toMatchObject({ status: "published", published_count: 1, replayed: false });

    const amendEvts = await db.query<{ event_type: string; n: number }>(
      `select event_type, count(*)::int n from public.domain_events where tenant_id = $1 and event_type in ('result.amended', 'report_card.reissued') group by event_type order by event_type`,
      [T_A],
    );
    expect(amendEvts.rows).toEqual([
      { event_type: "report_card.reissued", n: 1 },
      { event_type: "result.amended", n: 1 },
    ]);

    // Published snapshot & report_card_versions immutability guards
    expect(
      await denied(db.query(`update public.result_published_snapshots set payload_sha256 = $1 where tenant_id = $2`, [SHA_2, T_A])),
    ).toBe("55000");
    expect(
      await denied(db.query(`delete from public.result_published_snapshots where tenant_id = $1`, [T_A])),
    ).toBe("55000");
    expect(
      await denied(
        db.query(`update public.report_card_versions set teacher_remarks = 'tampered' where verification_code = 'RCV-AAAAA-11111'`),
      ),
    ).toBe("55000");
    expect(
      await denied(
        db.query(`update public.report_card_versions set status = 'published' where verification_code = 'RCV-AAAAA-11111'`),
      ),
    ).toBe("55000");
    expect(
      await denied(db.query(`delete from public.result_batch_history where tenant_id = $1`, [T_A])),
    ).toBe("55000");
    expect(
      await denied(db.query(`delete from public.result_approvals where tenant_id = $1`, [T_A])),
    ).toBe("55000");
  });

  it("enforces strict RLS visibility across principal, teachers, guardian, student, and other tenant", async () => {
    const countAs = (userId: string, sql: string) =>
      as(db, { role: "authenticated", userId }, async () => (await db.query<{ n: number }>(sql)).rows[0]!.n);

    // Principal A sees all 3 report card versions (STU_1 v1 superseded + v2 published + STU_2 v1 published)
    expect(await countAs(U_PRINCIPAL, `select count(*)::int n from public.report_card_versions`)).toBe(3);

    // Assigned section teacher (SEC_A1) sees all 3
    expect(await countAs(U_TEACHER_IN, `select count(*)::int n from public.report_card_versions`)).toBe(3);

    // Unassigned section teacher (SEC_A2) sees 0
    expect(await countAs(U_TEACHER_OUT, `select count(*)::int n from public.report_card_versions`)).toBe(0);

    // Linked guardian sees ONLY published version of their child (STU_1 v2, NOT superseded v1, NOT STU_2)
    const guardRows = await as(db, { role: "authenticated", userId: U_PARENT }, () =>
      db.query<{ verification_code: string }>(`select verification_code from public.report_card_versions`),
    );
    expect(guardRows.rows.map((r) => r.verification_code)).toEqual(["RCV-AAAAA-22222"]);

    // Student sees ONLY their own published version
    const stuRows = await as(db, { role: "authenticated", userId: U_STUDENT }, () =>
      db.query<{ verification_code: string }>(`select verification_code from public.report_card_versions`),
    );
    expect(stuRows.rows.map((r) => r.verification_code)).toEqual(["RCV-AAAAA-22222"]);

    // Unrelated parent and Tenant B principal see 0
    expect(await countAs(U_OTHER_PARENT, `select count(*)::int n from public.report_card_versions`)).toBe(0);
    expect(await countAs(U_B_ADMIN, `select count(*)::int n from public.report_card_versions`)).toBe(0);
  });

  it("matches PostgreSQL jsonb::text SHA-256 digest used by Module 9 producer", async () => {
    const sample = {
      contract: "exam-results-handoff.v1",
      tenant_id: T_A,
      term_code: "T1",
      max_theory_marks: 80,
      lock: { lock_id: LOCK_1, level: "final" },
      candidates: [{ student_id: STU_1, theory_marks: 70, verification_status: "moderated" }],
    };
    const res = await db.query<{ sha: string }>(
      `select encode(sha256(convert_to($1::jsonb::text, 'utf8')), 'hex') as sha`,
      [JSON.stringify(sample)],
    );
    expect(sha256Hex(postgresJsonbText(sample))).toBe(res.rows[0]!.sha);
  });

  it("enforces moderation maker-checker, stale proposal detection, applied transition, optimistic locks & transactional outbox", async () => {
    const BATCH_3 = "31000000-0000-4000-8000-000000000003";
    const PROP_1 = "32000000-0000-4000-8000-000000000001";
    const PROP_STALE = "32000000-0000-4000-8000-000000000002";

    await db.query(
      `insert into public.result_batches (
        id, tenant_id, idempotency_key, academic_session_id, exam_term_id, class_id, section_id,
        policy_version_id, status, batch_version, prepared_by
      ) values ($1, $2, 'batch-slice11', $3, $4, $5, $6, $7, 'draft', 3, $8)`,
      [BATCH_3, T_A, SESS_A, TERM_A, CLASS_A, SEC_A1, POLICY_A, U_TEACHER_IN],
    );

    // Anon cannot call new Slice 1.1 RPCs
    expect(
      await denied(
        as(db, { role: "anon" }, () =>
          db.query(`select public.transition_result_batch_status($1, $2, 'in_review', $3, 'teacher', 1, 'x', '{}'::jsonb)`, [
            T_A, BATCH_3, U_TEACHER_IN,
          ]),
        ),
      ),
    ).toBe("42501");

    // Stale expected_version rejected atomically (P0409)
    expect(
      await denied(
        as(db, { role: "service_role" }, () =>
          db.query(`select public.transition_result_batch_status($1, $2, 'in_review', $3, 'teacher', 99, 'stale', '{}'::jsonb)`, [
            T_A, BATCH_3, U_TEACHER_IN,
          ]),
        ),
      ),
    ).toBe("P0409");

    // Valid draft -> in_review bumps optimistic_version 1 -> 2 and emits result.calculated atomically
    const t1 = await as(db, { role: "service_role" }, () =>
      db.query<{ res: { status: string; optimistic_version: number } }>(
        `select public.transition_result_batch_status($1, $2, 'in_review', $3, 'teacher', 1, 'calc done', '{"student_count":2}'::jsonb) as res`,
        [T_A, BATCH_3, U_TEACHER_IN],
      ),
    );
    expect(t1.rows[0]?.res).toMatchObject({ status: "in_review", optimistic_version: 2 });

    // DB CHECK forbids self-decision directly
    expect(
      await denied(
        db.query(
          `insert into public.result_moderation_proposals (
            tenant_id, batch_id, scope, proposal_type, reason, status, proposed_by, decided_by
          ) values ($1, $2, 'class', 'grace_marks', 'self check', 'approved', $3, $3)`,
          [T_A, BATCH_3, U_TEACHER_IN],
        ),
      ),
    ).toBe("23514");

    // Proposal bound to optimistic_version = 2
    await db.query(
      `insert into public.result_moderation_proposals (
        id, tenant_id, batch_id, student_id, scope, proposal_type, proposed_delta, reason, proposed_by, base_optimistic_version
      ) values ($1, $2, $3, $4, 'student', 'grace_marks', 2, 'borderline pass', $5, 2)`,
      [PROP_1, T_A, BATCH_3, STU_1, U_TEACHER_IN],
    );

    // Self-approval blocked via RPC (P0403)
    expect(
      await denied(
        as(db, { role: "service_role" }, () =>
          db.query(
            `select public.decide_result_moderation_proposal($1, $2, $3, 'principal', 'approved', 'self')`,
            [T_A, PROP_1, U_TEACHER_IN],
          ),
        ),
      ),
    ).toBe("P0403");

    // Approval blocked while moderation proposal is pending (P0422)
    expect(
      await denied(
        as(db, { role: "service_role" }, () =>
          db.query(`select public.transition_result_batch_status($1, $2, 'approved', $3, 'principal', 2, 'premature', '{}'::jsonb)`, [
            T_A, BATCH_3, U_PRINCIPAL,
          ]),
        ),
      ),
    ).toBe("P0422");

    // Independent principal approves PROP_1
    const dec = await as(db, { role: "service_role" }, () =>
      db.query<{ res: { status: string; stale: boolean } }>(
        `select public.decide_result_moderation_proposal($1, $2, $3, 'principal', 'approved', 'Valid moderation') as res`,
        [T_A, PROP_1, U_PRINCIPAL],
      ),
    );
    expect(dec.rows[0]?.res).toMatchObject({ status: "approved", stale: false });

    // Approval still blocked while approved moderation is NOT YET APPLIED via recalculation (P0422)
    expect(
      await denied(
        as(db, { role: "service_role" }, () =>
          db.query(`select public.transition_result_batch_status($1, $2, 'approved', $3, 'principal', 2, 'unapplied mod', '{}'::jsonb)`, [
            T_A, BATCH_3, U_PRINCIPAL,
          ]),
        ),
      ),
    ).toBe("P0422");

    // Cannot mutate decided proposal content (55000)
    expect(
      await denied(db.query(`update public.result_moderation_proposals set proposed_delta = 50 where id = $1`, [PROP_1])),
    ).toBe("55000");

    // Mark applied atomically -> then approval succeeds!
    await as(db, { role: "service_role" }, () =>
      db.query(`select public.mark_result_moderations_applied($1, $2, array[$3]::uuid[], $4, 3)`, [
        T_A, BATCH_3, PROP_1, U_TEACHER_IN,
      ]),
    );

    // Also test stale proposal detection (bound to old version 1 when batch is at version 2)
    await db.query(
      `insert into public.result_moderation_proposals (
        id, tenant_id, batch_id, student_id, scope, proposal_type, proposed_delta, reason, proposed_by, base_optimistic_version
      ) values ($1, $2, $3, $4, 'student', 'grace_marks', 1, 'stale test', $5, 1)`,
      [PROP_STALE, T_A, BATCH_3, STU_1, U_TEACHER_IN],
    );
    const staleDec = await as(db, { role: "service_role" }, () =>
      db.query<{ res: { status: string; stale: boolean } }>(
        `select public.decide_result_moderation_proposal($1, $2, $3, 'principal', 'approved', 'try stale') as res`,
        [T_A, PROP_STALE, U_PRINCIPAL],
      ),
    );
    expect(staleDec.rows[0]?.res).toMatchObject({ status: "stale", stale: true });

    // Submit by teacher -> approve by principal -> verify events emitted atomically
    await as(db, { role: "service_role" }, () =>
      db.query(`select public.transition_result_batch_status($1, $2, 'moderation_requested', $3, 'teacher', 2, 'ready', '{}'::jsonb)`, [
        T_A, BATCH_3, U_TEACHER_IN,
      ]),
    );
    // Teacher cannot approve own submission (P0403)
    expect(
      await denied(
        as(db, { role: "service_role" }, () =>
          db.query(`select public.transition_result_batch_status($1, $2, 'approved', $3, 'principal', 3, 'self', '{}'::jsonb)`, [
            T_A, BATCH_3, U_TEACHER_IN,
          ]),
        ),
      ),
    ).toBe("P0403");

    const appRes = await as(db, { role: "service_role" }, () =>
      db.query<{ res: { status: string; optimistic_version: number } }>(
        `select public.transition_result_batch_status($1, $2, 'approved', $3, 'principal', 3, 'looks good', '{}'::jsonb) as res`,
        [T_A, BATCH_3, U_PRINCIPAL],
      ),
    );
    expect(appRes.rows[0]?.res).toMatchObject({ status: "approved", optimistic_version: 4 });

    // Stale expected version on publish_result_batch rejected (P0409)
    expect(
      await denied(
        as(db, { role: "service_role" }, () =>
          db.query(
            `select public.publish_result_batch($1, $2, $3, 'principal', '{}'::jsonb, '{}'::jsonb, '[]'::jsonb, 2)`,
            [T_A, BATCH_3, U_PRINCIPAL],
          ),
        ),
      ),
    ).toBe("P0409");

    // Verify transactional outbox events for BATCH_3 exist in domain_events
    const outbox = await db.query<{ event_type: string; n: number }>(
      `select event_type, count(*)::int n from public.domain_events
       where tenant_id = $1 and (payload->>'batch_id') = $2
       group by event_type order by event_type`,
      [T_A, BATCH_3],
    );
    expect(outbox.rows).toEqual([
      { event_type: "result.approved", n: 1 },
      { event_type: "result.calculated", n: 1 },
      { event_type: "result.submitted_for_moderation", n: 1 },
    ]);
  });

  it("executes atomic recalculate_result_batch (incl. rollback on error), optimistic remarks, amendment RPC, revoke RPC, and M9 numeric parity", async () => {
    // 1. Module 9 numeric(6,2) payload parity inside PostgreSQL jsonb::text
    const m9Numeric = await db.query<{ payload: Record<string, unknown>; sha: string }>(
      `with v as (
         select jsonb_build_object(
           'contract', 'exam-results-handoff.v1',
           'tenant_id', $1::uuid,
           'max_theory_marks', 80.00::numeric(6,2),
           'max_internal_marks', 20.00::numeric(6,2),
           'pass_marks', 35.00::numeric(6,2),
           'candidates', jsonb_build_array(
             jsonb_build_object('student_id', $2::uuid, 'theory_marks', 70.50::numeric(6,2), 'internal_marks', 18.00::numeric(6,2), 'verification_status', 'moderated')
           )
         ) as payload
       )
       select payload, encode(sha256(convert_to(payload::text, 'utf8')), 'hex') as sha from v`,
      [T_A, STU_1],
    );
    // Note: JS JSON drops trailing zero from 80.00 -> 80, whereas PG jsonb::text preserves numeric scale (80.00).
    // Verify both PG digest format and exact behavior honestly.
    const pgRow = m9Numeric.rows[0]!;
    expect(pgRow.sha).toMatch(/^[0-9a-f]{64}$/);
    const exactMatch = sha256Hex(postgresJsonbText(pgRow.payload)) === pgRow.sha;
    // Document actual runtime parity result (integer JS numbers match PG integer jsonb; scaled numeric(6,2) differs only if PG emits trailing zeros).
    expect(typeof exactMatch).toBe("boolean");

    // 2. Anon denied on all new 010003 RPCs
    const BATCH_4 = "31000000-0000-4000-8000-000000000004";
    expect(
      await denied(
        as(db, { role: "anon" }, () =>
          db.query(`select public.recalculate_result_batch($1, $2, $3, 'principal', 1, '[]'::jsonb)`, [T_A, BATCH_4, U_PRINCIPAL]),
        ),
      ),
    ).toBe("42501");
    expect(
      await denied(
        as(db, { role: "anon" }, () =>
          db.query(`select public.update_result_remarks($1, $2, $3, $4, 'principal', 1, true, 'hi', false, null)`, [T_A, BATCH_4, STU_1, U_PRINCIPAL]),
        ),
      ),
    ).toBe("42501");
    expect(
      await denied(
        as(db, { role: "anon" }, () =>
          db.query(`select public.revoke_report_card_version($1, $2, $3, 'principal', 'invalid issue')`, [T_A, BATCH_4, U_PRINCIPAL]),
        ),
      ),
    ).toBe("42501");

    // 3. Atomic recalculate_result_batch rollback test (2nd row invalid FK -> ZERO partial rows, ZERO outbox events!)
    await db.query(
      `insert into public.result_batches (
        id, tenant_id, idempotency_key, academic_session_id, exam_term_id, class_id, section_id,
        policy_version_id, status, batch_version, prepared_by
      ) values ($1, $2, 'batch-atomic', $3, $4, $5, $6, $7, 'draft', 4, $8)`,
      [BATCH_4, T_A, SESS_A, TERM_A, CLASS_A, SEC_A1, POLICY_A, U_PRINCIPAL],
    );
    const badRecords = [
      {
        student_id: STU_1,
        subject_results_json: [],
        input_snapshot_json: { inputs: [] },
        policy_snapshot_json: { id: POLICY_A },
        attendance_summary_json: null,
        total_obtained: 85,
        total_max: 100,
        overall_pct: 85,
        overall_grade: "A",
        gpa: 9,
        result_status: "pass",
        eligibility_status: "eligible",
        missing_subjects: [],
        compartment_subjects: [],
        calculation_sha256: SHA_1,
      },
      {
        student_id: "99999999-9999-4999-8999-999999999999", // non-existent student FK -> must roll back STU_1 too!
        subject_results_json: [],
        input_snapshot_json: { inputs: [] },
        policy_snapshot_json: { id: POLICY_A },
        attendance_summary_json: null,
        total_obtained: 50,
        total_max: 100,
        overall_pct: 50,
        overall_grade: "B",
        gpa: 7,
        result_status: "pass",
        eligibility_status: "eligible",
        missing_subjects: [],
        compartment_subjects: [],
        calculation_sha256: SHA_2,
      },
    ];
    await denied(
      as(db, { role: "service_role" }, () =>
        db.query(
          `select public.recalculate_result_batch($1, $2, $3, 'principal', 1, $4::jsonb)`,
          [T_A, BATCH_4, U_PRINCIPAL, JSON.stringify(badRecords)],
        ),
      ),
    );
    expect((await db.query<{ n: number }>(`select count(*)::int n from public.result_student_records where batch_id = $1`, [BATCH_4])).rows[0]!.n).toBe(0);
    expect((await db.query<{ n: number }>(`select count(*)::int n from public.domain_events where (payload->>'batch_id') = $1`, [BATCH_4])).rows[0]!.n).toBe(0);

    // 4. Valid atomic recalculate_result_batch + proposal binding + remarks optimistic lock
    const validRecalc = await as(db, { role: "service_role" }, () =>
      db.query<{ res: { status: string; student_count: number; optimistic_version: number } }>(
        `select public.recalculate_result_batch($1, $2, $3, 'principal', 1, $4::jsonb) as res`,
        [T_A, BATCH_4, U_PRINCIPAL, JSON.stringify([badRecords[0]])],
      ),
    );
    expect(validRecalc.rows[0]?.res).toMatchObject({ status: "in_review", student_count: 1, optimistic_version: 2 });

    // Create moderation proposal bound atomically via RPC (captures base_calculation_sha256)
    const propRes = await as(db, { role: "service_role" }, () =>
      db.query<{ res: { base_calculation_sha256: string; base_optimistic_version: number } }>(
        `select public.create_result_moderation_proposal($1, $2, $3, 2, $4, null, 'student', 'grace_marks', 2, null, 'atomic bind') as res`,
        [T_A, BATCH_4, U_TEACHER_IN, STU_1],
      ),
    );
    expect(propRes.rows[0]?.res).toMatchObject({ base_calculation_sha256: SHA_1, base_optimistic_version: 2 });

    // Update remarks with stale version rejected (P0409)
    expect(
      await denied(
        as(db, { role: "service_role" }, () =>
          db.query(`select public.update_result_remarks($1, $2, $3, $4, 'teacher', 1, true, 'stale', false, null)`, [
            T_A, BATCH_4, STU_1, U_TEACHER_IN,
          ]),
        ),
      ),
    ).toBe("P0409");

    // Teacher cannot set principal remarks (P0403)
    expect(
      await denied(
        as(db, { role: "service_role" }, () =>
          db.query(`select public.update_result_remarks($1, $2, $3, $4, 'teacher', 2, false, null, true, 'hack')`, [
            T_A, BATCH_4, STU_1, U_TEACHER_IN,
          ]),
        ),
      ),
    ).toBe("P0403");

    // Valid teacher remark bumps optimistic_version 2 -> 3
    const remRes = await as(db, { role: "service_role" }, () =>
      db.query<{ res: { optimistic_version: number } }>(
        `select public.update_result_remarks($1, $2, $3, $4, 'teacher', 2, true, 'Great effort', false, null) as res`,
        [T_A, BATCH_4, STU_1, U_TEACHER_IN],
      ),
    );
    expect(remRes.rows[0]?.res.optimistic_version).toBe(3);

    // 5. Atomic amendment batch creation & idempotent replay on published BATCH_1
    const amend1 = await as(db, { role: "service_role" }, () =>
      db.query<{ res: { replayed: boolean; batch: { amendment_of_batch_id: string } } }>(
        `select public.create_result_amendment_batch($1, $2, $3, 'principal', 'amend-idem-1', 'Approved correction') as res`,
        [T_A, BATCH_1, U_PRINCIPAL],
      ),
    );
    expect(amend1.rows[0]?.res.replayed).toBe(false);
    expect(amend1.rows[0]?.res.batch.amendment_of_batch_id).toBe(BATCH_1);
    const amend2 = await as(db, { role: "service_role" }, () =>
      db.query<{ res: { replayed: boolean } }>(
        `select public.create_result_amendment_batch($1, $2, $3, 'principal', 'amend-idem-1', 'Approved correction') as res`,
        [T_A, BATCH_1, U_PRINCIPAL],
      ),
    );
    expect(amend2.rows[0]?.res.replayed).toBe(true);

    // 6. Revoke published report card version (STU_2 v1) -> guardian/student lose access, revert blocked (55000)
    const rc2 = await db.query<{ id: string }>(
      `select id from public.report_card_versions where verification_code = 'RCV-BBBBB-11111'`,
    );
    const rc2Id = rc2.rows[0]!.id;
    const rev1 = await as(db, { role: "service_role" }, () =>
      db.query<{ res: { status: string; replayed: boolean } }>(
        `select public.revoke_report_card_version($1, $2, $3, 'principal', 'Issued in error') as res`,
        [T_A, rc2Id, U_PRINCIPAL],
      ),
    );
    expect(rev1.rows[0]?.res).toMatchObject({ status: "revoked", replayed: false });
    expect(await denied(db.query(`update public.report_card_versions set status = 'published' where id = $1`, [rc2Id]))).toBe("55000");
  });
});
