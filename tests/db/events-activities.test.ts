import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { as, createDb, denied } from "./harness";

const TENANT = "00000000-0000-4000-8000-000000000024";
const PRINCIPAL = "10000000-0000-4000-8000-000000000024";
const PARENT = "10000000-0000-4000-8000-000000000025";
const STUDENT_ONE_USER = "10000000-0000-4000-8000-000000000026";
const STUDENT_TWO_USER = "10000000-0000-4000-8000-000000000027";
const STUDENT_ONE = "20000000-0000-4000-8000-000000000024";
const STUDENT_TWO = "20000000-0000-4000-8000-000000000025";
const GUARDIAN = "30000000-0000-4000-8000-000000000024";
const SESSION = "40000000-0000-4000-8000-000000000024";
const NOTICE = "50000000-0000-4000-8000-000000000024";
const CONSENT = "60000000-0000-4000-8000-000000000024";

let db: PGlite;

beforeAll(async () => {
  db = await createDb();
  await db.exec(`
    insert into auth.users (id) values
      ('${PRINCIPAL}'), ('${PARENT}'), ('${STUDENT_ONE_USER}'), ('${STUDENT_TWO_USER}');
    insert into public.tenants (id, slug, board, name)
      values ('${TENANT}', 'events-school', 'CBSE', 'Synthetic Events School');
    insert into public.tenant_memberships (tenant_id, user_id, role, status) values
      ('${TENANT}', '${PRINCIPAL}', 'principal', 'active'),
      ('${TENANT}', '${PARENT}', 'parent', 'active'),
      ('${TENANT}', '${STUDENT_ONE_USER}', 'student', 'active'),
      ('${TENANT}', '${STUDENT_TWO_USER}', 'student', 'active');
    insert into public.academic_sessions (id, tenant_id, name, starts_on, ends_on, is_active, status)
      values ('${SESSION}', '${TENANT}', '2026-27', '2026-04-01', '2027-03-31', true, 'active');
    insert into public.students (id, tenant_id, admission_no, full_name, class_label, user_id) values
      ('${STUDENT_ONE}', '${TENANT}', 'SYN-001', 'Synthetic Student One', 'Grade 7', '${STUDENT_ONE_USER}'),
      ('${STUDENT_TWO}', '${TENANT}', 'SYN-002', 'Synthetic Student Two', 'Grade 7', '${STUDENT_TWO_USER}');
    insert into public.guardians (id, tenant_id, user_id, full_name, phone)
      values ('${GUARDIAN}', '${TENANT}', '${PARENT}', 'Synthetic Guardian', '+919876543210');
    insert into public.student_guardians (tenant_id, student_id, guardian_id, relationship)
      values ('${TENANT}', '${STUDENT_ONE}', '${GUARDIAN}', 'legal_guardian');
    insert into public.consent_notice_versions (id, tenant_id, purpose, version, summary, text_sha256)
      values ('${NOTICE}', '${TENANT}', 'educational_safety', 1, 'Synthetic event participation notice', repeat('a',64));
    insert into public.consent_events (
      id, tenant_id, student_id, purpose, action, notice_version_id, guardian_name,
      guardian_relation, verification_method, actor_id
    ) values (
      '${CONSENT}', '${TENANT}', '${STUDENT_ONE}', 'educational_safety', 'grant', '${NOTICE}',
      'Synthetic Guardian', 'legal_guardian', 'school_record', '${PARENT}'
    );
    insert into public.tenant_entitlements (tenant_id, plugin_key, enabled)
      values ('${TENANT}', 'fee_recovery', true);
  `);
});

afterAll(async () => {
  if (db) await db.close();
});

async function createEvent(options: {
  maxParticipants?: number;
  waitlist?: boolean;
  guardianConsent?: boolean;
  feePaise?: number;
} = {}) {
  const input = {
    academic_session_id: SESSION,
    title: `Synthetic event ${crypto.randomUUID()}`,
    event_type: "workshop",
    category: "academic",
    calendar_type: "academic",
    starts_on: "2027-01-15",
    ends_on: "2027-01-15",
    max_participants: options.maxParticipants ?? 1,
    waitlist_enabled: options.waitlist ?? false,
    requires_guardian_consent: options.guardianConsent ?? false,
    fee_amount_paise: options.feePaise ?? 0,
    eligibility_json: {},
  };
  const result = await as(db, { role: "service_role" }, () => db.query<{ event: { id: string } }>(
    `select public.activities_event_create_v1($1,$2,$3::jsonb) as event`,
    [TENANT, PRINCIPAL, JSON.stringify(input)],
  ));
  const id = result.rows[0]!.event.id;
  await as(db, { role: "service_role" }, () => db.query(
    `select public.activities_event_decide_v1($1,$2,$3,'approved',null)`,
    [TENANT, PRINCIPAL, id],
  ));
  await as(db, { role: "service_role" }, () => db.query(
    `select public.activities_event_status_v1($1,$2,$3,'registration_open')`,
    [TENANT, PRINCIPAL, id],
  ));
  return id;
}

async function register(eventId: string, studentId: string, userId: string, key: string) {
  return as(db, { role: "service_role" }, () => db.query<{ result: { participation: { id: string; status: string }; replayed: boolean; fee: unknown } }>(
    `select public.activities_event_register_v1($1,$2,$3,$4,null,$5,null,null,null,null) as result`,
    [TENANT, userId, eventId, studentId, key],
  ));
}

describe("Module 24 event workflow", () => {
  it("approves and schedules events, writes approval/audit history, and exposes forced-RLS reads", async () => {
    const eventId = await createEvent();
    const rows = await as(db, { role: "authenticated", userId: PRINCIPAL }, () =>
      db.query<{ approval_status: string; status: string }>(
        `select approval_status, status from public.school_events where tenant_id = $1 and id = $2`,
        [TENANT, eventId],
      ));
    expect(rows.rows[0]).toEqual({ approval_status: "approved", status: "registration_open" });

    const approvalCount = await db.query<{ n: number }>(
      `select count(*)::int as n from public.event_approvals where tenant_id = $1 and event_id = $2`,
      [TENANT, eventId],
    );
    const auditCount = await db.query<{ n: number }>(
      `select count(*)::int as n from public.dpdp_audit_logs where tenant_id = $1 and resource_id = $2`,
      [TENANT, eventId],
    );
    expect(approvalCount.rows[0]!.n).toBe(1);
    expect(auditCount.rows[0]!.n).toBeGreaterThanOrEqual(3);

    expect(await as(db, { role: "service_role" }, () => denied(db.exec(
      `update public.event_approvals set comments = 'tampered' where tenant_id = '${TENANT}' and event_id = '${eventId}'`,
    )))).toBe("42501");
  });

  it("serializes capacity allocation, makes participant retries idempotent, and promotes waitlisted students", async () => {
    const eventId = await createEvent({ maxParticipants: 1, waitlist: true });
    const first = await register(eventId, STUDENT_ONE, STUDENT_ONE_USER, "synthetic-key-one");
    const replay = await register(eventId, STUDENT_ONE, STUDENT_ONE_USER, "synthetic-key-one");
    const second = await register(eventId, STUDENT_TWO, STUDENT_TWO_USER, "synthetic-key-two");
    expect(first.rows[0]!.result.participation.status).toBe("registered");
    expect(replay.rows[0]!.result.replayed).toBe(true);
    expect(second.rows[0]!.result.participation.status).toBe("waitlisted");

    const studentRows = await as(db, { role: "authenticated", userId: STUDENT_ONE_USER }, () =>
      db.query<{ student_id: string }>(
        `select student_id from public.event_participations where tenant_id = $1 and event_id = $2`,
        [TENANT, eventId],
      ));
    expect(studentRows.rows).toEqual([{ student_id: STUDENT_ONE }]);
    const parentRows = await as(db, { role: "authenticated", userId: PARENT }, () =>
      db.query<{ student_id: string }>(
        `select student_id from public.event_participations where tenant_id = $1 and event_id = $2`,
        [TENANT, eventId],
      ));
    expect(parentRows.rows).toEqual([{ student_id: STUDENT_ONE }]);

    const firstParticipation = first.rows[0]!.result.participation.id;
    await as(db, { role: "service_role" }, () => db.query(
      `select public.activities_event_participation_cancel_v1($1,$2,$3,$4)`,
      [TENANT, STUDENT_ONE_USER, eventId, firstParticipation],
    ));
    const statuses = await db.query<{ student_id: string; status: string }>(
      `select student_id, status from public.event_participations where tenant_id = $1 and event_id = $2 order by student_id`,
      [TENANT, eventId],
    );
    expect(statuses.rows).toEqual([
      { student_id: STUDENT_ONE, status: "cancelled" },
      { student_id: STUDENT_TWO, status: "registered" },
    ]);
  });

  it("routes event notifications to configured audiences and retains participant cancellation targets", async () => {
    const eventId = await createEvent({ maxParticipants: 2 });
    const registration = await register(eventId, STUDENT_ONE, STUDENT_ONE_USER, "notification-registration");
    const participationId = registration.rows[0]!.result.participation.id;
    const routed = await as(db, { role: "service_role" }, () => db.query<{
      audience: string;
      recipient_phone: string | null;
      student_id: string | null;
      target_key: string;
      variables: string[];
    }>(
      `select * from public.activities_event_notification_v1($1,$2,$3,'activities.event.participation_registered')`,
      [TENANT, eventId, participationId],
    ));
    expect(routed.rows).toContainEqual(expect.objectContaining({
      audience: "parent",
      recipient_phone: "+919876543210",
      student_id: STUDENT_ONE,
      variables: expect.arrayContaining(["Synthetic Student One"]),
    }));
    expect(routed.rows.some((row) => row.audience === "staff")).toBe(true);

    await as(db, { role: "service_role" }, () => db.query(
      `select public.activities_event_cancel_v1($1,$2,$3,'Synthetic cancellation')`,
      [TENANT, PRINCIPAL, eventId],
    ));
    const queued = await db.query<{ count: number }>(
      `select count(*)::int as count from public.domain_events
        where tenant_id = $1 and event_type = 'activities.event.participation_event_cancelled'
          and payload->>'participation_id' = $2`,
      [TENANT, participationId],
    );
    expect(queued.rows[0]!.count).toBe(1);
    const afterCancellation = await as(db, { role: "service_role" }, () => db.query<{
      audience: string;
      recipient_phone: string | null;
    }>(
      `select audience, recipient_phone from public.activities_event_notification_v1($1,$2,$3,'activities.event.participation_event_cancelled')`,
      [TENANT, eventId, participationId],
    ));
    expect(afterCancellation.rows).toContainEqual({ audience: "parent", recipient_phone: "+919876543210" });
  });

  it("rejects over-capacity registration when waitlisting is disabled, including concurrent attempts", async () => {
    const eventId = await createEvent({ maxParticipants: 1, waitlist: false });
    const attempts = await Promise.allSettled([
      register(eventId, STUDENT_ONE, STUDENT_ONE_USER, "concurrent-key-one"),
      register(eventId, STUDENT_TWO, STUDENT_TWO_USER, "concurrent-key-two"),
    ]);
    expect(attempts.filter((attempt) => attempt.status === "fulfilled")).toHaveLength(1);
    const rejected = attempts.find((attempt) => attempt.status === "rejected");
    expect((rejected as PromiseRejectedResult).reason.code).toBe("P0413");

    const count = await db.query<{ n: number }>(
      `select count(*)::int as n from public.event_participations where tenant_id = $1 and event_id = $2 and status = 'registered'`,
      [TENANT, eventId],
    );
    expect(count.rows[0]!.n).toBe(1);
  });

  it("tracks check-in and keeps event edits in the approval workflow", async () => {
    const eventId = await createEvent({ maxParticipants: 2 });
    const registration = await register(eventId, STUDENT_ONE, STUDENT_ONE_USER, "attendance-registration");
    await register(eventId, STUDENT_TWO, STUDENT_TWO_USER, "attendance-registration-two");
    const participationId = registration.rows[0]!.result.participation.id;
    await as(db, { role: "service_role" }, () => db.query(
      `select public.activities_event_checkin_v1($1,$2,$3,$4,true)`,
      [TENANT, PRINCIPAL, eventId, participationId],
    ));
    const attendance = await db.query<{ status: string; checked_in_at: string }>(
      `select status, checked_in_at from public.event_participations where tenant_id = $1 and id = $2`,
      [TENANT, participationId],
    );
    expect(attendance.rows[0]!.status).toBe("checked_in");
    expect(attendance.rows[0]!.checked_in_at).toBeTruthy();

    const report = await db.query<{ result: { summary: { total_participants: number; checked_in: number; capacity_utilization: number } } }>(
      `select public.activities_event_report_v1($1,$2,$3) as result`,
      [TENANT, PRINCIPAL, eventId],
    );
    expect(report.rows[0]!.result.summary).toMatchObject({
      total_participants: 2,
      checked_in: 1,
      capacity_utilization: 1,
    });
    const analytics = await db.query<{ result: { total_events: number; trends: Array<{ month: string }> } }>(
      `select public.activities_event_analytics_v1($1,$2,$3::date,$4::date) as result`,
      [TENANT, PRINCIPAL, null, null],
    );
    expect(analytics.rows[0]!.result.total_events).toBeGreaterThan(0);
    expect(analytics.rows[0]!.result.trends).toContainEqual(expect.objectContaining({ month: "2027-01" }));

    await as(db, { role: "service_role" }, () => db.query(
      `select public.activities_event_update_v1($1,$2,$3,$4::jsonb)`,
      [TENANT, PRINCIPAL, eventId, JSON.stringify({ venue: "Synthetic Hall" })],
    ));
    const event = await db.query<{ venue: string; approval_status: string; status: string }>(
      `select venue, approval_status, status from public.school_events where tenant_id = $1 and id = $2`,
      [TENANT, eventId],
    );
    expect(event.rows[0]).toEqual({ venue: "Synthetic Hall", approval_status: "pending", status: "planned" });

    const overCapacity = await as(db, { role: "service_role" }, () => denied(db.query(
      `select public.activities_event_update_v1($1,$2,$3,$4::jsonb)`,
      [TENANT, PRINCIPAL, eventId, JSON.stringify({ max_participants: 1 })],
    )));
    expect(overCapacity).toBe("P0413");
  });

  it("requires Module 4 educational-safety consent and revokes an existing participation", async () => {
    const eventId = await createEvent({ guardianConsent: true });
    const withoutConsent = await as(db, { role: "service_role" }, () => denied(db.query(
      `select public.activities_event_register_v1($1,$2,$3,$4,null,$5,null,null,null,null)`,
      [TENANT, STUDENT_ONE_USER, eventId, STUDENT_ONE, "missing-consent-key"],
    )));
    expect(withoutConsent).toBe("P0451");

    await as(db, { role: "service_role" }, () => db.query(
      `select public.activities_event_consent_v1($1,$2,$3,$4,'granted')`,
      [TENANT, PARENT, eventId, STUDENT_ONE],
    ));
    const registration = await register(eventId, STUDENT_ONE, STUDENT_ONE_USER, "consented-registration");
    expect(registration.rows[0]!.result.participation.status).toBe("registered");
    await as(db, { role: "service_role" }, () => db.query(
      `select public.activities_event_consent_v1($1,$2,$3,$4,'revoked')`,
      [TENANT, PARENT, eventId, STUDENT_ONE],
    ));
    const status = await db.query<{ status: string }>(
      `select status from public.event_participations where tenant_id = $1 and event_id = $2 and student_id = $3`,
      [TENANT, eventId, STUDENT_ONE],
    );
    expect(status.rows[0]!.status).toBe("cancelled");
  });

  it("cancels future event participation when Module 4 educational-safety consent is withdrawn", async () => {
    const eventId = await createEvent({ guardianConsent: true });
    await as(db, { role: "service_role" }, () => db.query(
      `select public.activities_event_consent_v1($1,$2,$3,$4,'granted')`,
      [TENANT, PARENT, eventId, STUDENT_ONE],
    ));
    const registration = await register(eventId, STUDENT_ONE, STUDENT_ONE_USER, "global-consent-registration");

    await db.query(
      `insert into public.consent_events (
        tenant_id, student_id, purpose, action, actor_id, reason
      ) values ($1,$2,'educational_safety','revoke',$3,'Synthetic consent withdrawal')`,
      [TENANT, STUDENT_ONE, PARENT],
    );
    const status = await db.query<{ status: string }>(
      `select status from public.event_participations where id = $1`,
      [registration.rows[0]!.result.participation.id],
    );
    expect(status.rows[0]!.status).toBe("cancelled");
  });

  it("creates Module 11 collect requests and moves paid participants from payment-pending to registered", async () => {
    const eventId = await createEvent({ feePaise: 725 });
    const registration = await register(eventId, STUDENT_ONE, STUDENT_ONE_USER, "fee-registration-key");
    const result = registration.rows[0]!.result;
    expect(result.participation.status).toBe("pending_payment");
    expect(result.fee).toMatchObject({ payable_paise: 725 });

    await db.query(
      `update public.fee_collect_requests set status = 'paid' where id = $1`,
      [(result.fee as { request_id: string }).request_id],
    );
    const participant = await db.query<{ status: string }>(
      `select status from public.event_participations where id = $1`,
      [result.participation.id],
    );
    expect(participant.rows[0]!.status).toBe("registered");
  });
});
