/**
 * Module 35 — Extended Day & Clubs, on one database with M3 (students), M4 (guardians),
 * M8 (school attendance), M11 (billing), M18 (notifications), M24 (school_clubs),
 * M27/M28 (roles, campus scope), and M34 (sup_accommodations).
 * Synthetic data only.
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
const h = (fn: string, actor: string, args: Record<string, unknown> = {}, tenant = A) =>
  call<Any>(rpc, fn, { p_tenant_id: tenant, p_actor_id: actor, ...args });
const code = async (p: PromiseLike<unknown>) => {
  try {
    await p;
  } catch (e) {
    if (e instanceof RpcError) return e.code;
    return String((e as Error).message ?? e);
  }
  throw new Error("expected an error");
};
const q = async <R = Record<string, unknown>>(sql: string) => (await db.query<R>(sql)).rows;
const stu = (n: number) => `a${String(n).padStart(7, "0")}-0000-4000-8000-0000000000f1`;
const uid = (n: number) => `f${String(n).padStart(7, "0")}-0000-4000-8000-000000000001`;
const X = {
  coord: uid(1),
  mgr: uid(2),
  inst: uid(3),
  sup: uid(4),
  fin: uid(5),
  northCoord: uid(6),
  parent1: uid(7),
  parent2: uid(8),
  student1: uid(9),
  outsider: uid(10),
  teach: uid(11),
};
const GUARD1 = "f0000099-0000-4000-8000-0000000000a1";
const GUARD2 = "f0000099-0000-4000-8000-0000000000a2";
const CLUB1 = "f0000088-0000-4000-8000-0000000000c1";
const TODAY = new Date().toISOString().slice(0, 10);
const END_DATE = new Date(Date.now() + 90 * 86400000).toISOString().slice(0, 10);

beforeAll(async () => {
  db = await createDb();
  rpc = pgliteRpc(db);
  await seedMulticampus(db);

  const staff = [X.coord, X.mgr, X.inst, X.sup, X.fin, X.northCoord, X.teach];
  await db.exec(`
    insert into auth.users (id) values ${Object.values(X).map((u) => `('${u}')`).join(",")};
    insert into public.tenant_memberships (tenant_id, user_id, role, status) values
      ${staff.map((u) => `('${A}', '${u}', '${u === X.teach || u === X.inst ? "teacher" : "admin_staff"}', 'active')`).join(",")},
      ('${A}', '${X.parent1}', 'parent', 'active'),
      ('${A}', '${X.parent2}', 'parent', 'active'),
      ('${A}', '${X.student1}', 'student', 'active');
    insert into public.membership_scopes (tenant_id, membership_id, kind, ref_id, ref_label)
      select '${A}', m.id, 'campus', null, '*' from public.tenant_memberships m
      where m.tenant_id = '${A}' and m.user_id in (${staff.filter((u) => u !== X.northCoord).map((u) => `'${u}'`).join(",")});
    insert into public.membership_scopes (tenant_id, membership_id, kind, ref_id)
      select '${A}', m.id, 'campus', '${C.north}' from public.tenant_memberships m
      where m.tenant_id = '${A}' and m.user_id = '${X.northCoord}';
    insert into public.guardians (id, tenant_id, user_id, full_name, phone) values
      ('${GUARD1}', '${A}', '${X.parent1}', 'Priya Sharma', '+919800000101'),
      ('${GUARD2}', '${A}', '${X.parent2}', 'Rohan Verma', '+919800000102');
    insert into public.student_guardians (tenant_id, student_id, guardian_id, relationship, is_primary, can_pickup, receives_alerts) values
      ('${A}', '${stu(1)}', '${GUARD1}', 'mother', true, true, true),
      ('${A}', '${stu(2)}', '${GUARD2}', 'father', true, true, true);
    insert into public.school_clubs (id, tenant_id, name, category, max_members, is_active) values
      ('${CLUB1}', '${A}', 'Robotics & AI Lab', 'stem', 25, true);
  `);

  const D = (user: string, role: string, campus?: string) =>
    h("ext_duty_assign_v1", U.pA, { p_user_id: user, p_role: role, p_campus_id: campus ?? null });
  await D(X.coord, "coordinator");
  await D(X.mgr, "programme_manager");
  await D(X.inst, "instructor");
  await D(X.sup, "supervisor");
  await D(X.fin, "finance_viewer");
  await D(X.northCoord, "coordinator", C.north);
}, 600_000);

describe("1. Duties & Access Control", () => {
  it("restricts duty assignment to principals/admins and blocks non-staff", async () => {
    expect(await code(h("ext_duty_assign_v1", X.coord, { p_user_id: X.teach, p_role: "instructor" }))).toBe("42501");
    expect(await code(h("ext_duty_assign_v1", U.pA, { p_user_id: X.parent1, p_role: "instructor" }))).toBe("22023");
    expect(await code(h("ext_duty_assign_v1", U.pA, { p_user_id: X.teach, p_role: "invalid_role" }))).toBe("23514");
    const access = await h("ext_my_access_v1", X.coord);
    expect(access.duties.map((d: Any) => d.role)).toContain("coordinator");
  });
});

describe("2. Programmes, Versioning & M24 Club Integration", () => {
  let progId: string;
  let prog2Id: string;

  it("creates, versions, publishes, and links a programme to an existing M24 school_club", async () => {
    const p1 = await h("ext_programme_save_v1", X.coord, {
      p: {
        campus_id: C.north,
        code: "EXT-ROB-01",
        title: "After-School Robotics Studio",
        category: "club_extended",
        starts_on: TODAY,
        ends_on: END_DATE,
        age_min: 8,
        age_max: 14,
        capacity: 1,
        waitlist_limit: 5,
        supervision_ratio: 10,
        fee_amount_paise: 250000,
        requires_approval: false,
        schedule_summary: "Mon/Wed 15:30–17:00",
      },
    });
    progId = p1.id;
    expect(p1.version).toBe(1);
    expect(p1.status).toBe("draft");

    // Update increments version and appends immutable version snapshot
    const p1v2 = await h("ext_programme_save_v1", X.mgr, {
      p: {
        id: progId,
        campus_id: C.north,
        code: "EXT-ROB-01",
        title: "After-School Robotics Studio",
        category: "club_extended",
        starts_on: TODAY,
        ends_on: END_DATE,
        capacity: 1,
        waitlist_limit: 5,
        min_staff_ratio: 8,
        fee_amount_paise: 300000,
        requires_approval: false,
      },
    });
    expect(p1v2.version).toBe(2);
    const versions = await q(`select version_no from public.ext_programme_versions where programme_id = '${progId}' order by version_no`);
    expect(versions.map((v) => v.version_no)).toEqual([1, 2]);

    // Publish programme
    const pub = await h("ext_programme_status_v1", X.coord, { p_programme_id: progId, p_status: "published" });
    expect(pub.status).toBe("published");

    // Link existing M24 club
    const link = await h("ext_club_link_save_v1", X.coord, {
      p: { club_id: CLUB1, programme_id: progId, campus_id: C.north, operational_notes: "Uses STEM Lab B" },
    });
    expect(link.club_id).toBe(CLUB1);
    const clubRes = await h("ext_club_links_list_v1", X.coord);
    expect(clubRes.links.length).toBeGreaterThanOrEqual(1);
    expect(clubRes.links[0].club_name).toBe("Robotics & AI Lab");

    // Create a second programme on South campus for campus-scope and transfer tests
    const p2 = await h("ext_programme_save_v1", X.coord, {
      p: {
        campus_id: C.south,
        code: "EXT-ART-02",
        title: "South Campus Art Studio",
        category: "after_school",
        starts_on: TODAY,
        ends_on: END_DATE,
        capacity: 5,
        waitlist_limit: 5,
        fee_amount_paise: 150000,
      },
    });
    prog2Id = p2.id;
    await h("ext_programme_status_v1", X.coord, { p_programme_id: prog2Id, p_status: "published" });

    // North-only coordinator cannot see South campus programme
    const northList = await h("ext_programmes_list_v1", X.northCoord);
    expect(northList.some((x: Any) => x.id === progId)).toBe(true);
    expect(northList.some((x: Any) => x.id === prog2Id)).toBe(false);
  });

  it("enforces capacity locking, waitlist ordering, promotion, and prevents overbooking", async () => {
    // Guardian 1 requests enrolment for stu(1) -> pending_approval, then coordinator approves -> active (capacity = 1)
    const e1Req = await h("ext_enrol_v1", X.parent1, {
      p: { programme_id: progId, student_id: stu(1), idempotency_key: "enr-stu1-rob-001" },
    });
    expect(e1Req.status).toBe("pending_approval");
    const e1 = await h("ext_enrolment_decide_v1", X.coord, { p_enrolment_id: e1Req.id, p_approve: true });
    expect(e1.status).toBe("active");

    // Guardian 2 cannot enrol stu(1) (not their child)
    expect(await code(h("ext_enrol_v1", X.parent2, { p: { programme_id: progId, student_id: stu(1), idempotency_key: "enr-unauth-001" } }))).toBe("42501");

    // Guardian 2 enrols stu(2) -> capacity full, placed on waitlist #1
    const e2 = await h("ext_enrol_v1", X.parent2, {
      p: { programme_id: progId, student_id: stu(2), idempotency_key: "enr-stu2-rob-001" },
    });
    expect(e2.status).toBe("waitlisted");
    expect(e2.waitlist_position).toBe(1);

    // Trying to promote e2 while capacity is full must be refused with P0409 (no overbooking)
    expect(await code(h("ext_waitlist_promote_v1", X.coord, { p_enrolment_id: e2.id }))).toBe("P0409");

    // Cancel e1, then promote e2 -> succeeds cleanly
    await h("ext_enrolment_cancel_v1", X.coord, { p_enrolment_id: e1.id, p_status: "cancelled", p_reason: "Schedule change" });
    const promoted = await h("ext_waitlist_promote_v1", X.coord, { p_enrolment_id: e2.id });
    expect(promoted.status).toBe("active");

    // Re-enrol stu(1) in South Campus Art Studio for session & pickup tests
    const e1South = await h("ext_enrol_v1", X.coord, {
      p: { programme_id: prog2Id, student_id: stu(1), idempotency_key: "enr-stu1-art-001" },
    });
    expect(e1South.status).toBe("active");
  });
});

describe("3. Sessions, Supervision Ratios, Pickup Safety & M8 Isolation", () => {
  let sessId: string;
  let progId: string;
  let authId: string;

  it("creates sessions, enforces supervision ratio, and checks in/out with strict pickup verification", async () => {
    const progs = await h("ext_programmes_list_v1", X.coord);
    const northProg = progs.find((p: Any) => p.code === "EXT-ROB-01");
    progId = northProg.id;

    const sess = await h("ext_session_create_v1", X.coord, {
      p: {
        programme_id: progId,
        title: "Robotics Week 1",
        session_date: TODAY,
        starts_at: "15:30",
        ends_at: "17:00",
        venue_label: "STEM Lab B",
      },
    });
    sessId = sess.id;

    // Assign instructor & verify supervision ratio
    await h("ext_staff_assign_v1", X.coord, {
      p: { programme_id: progId, session_id: sessId, staff_user_id: X.inst, role: "instructor" },
    });
    const ratio = await h("ext_session_supervision_check_v1", X.coord, { p_session_id: sessId });
    expect(ratio.meets_supervision).toBe(true);
    expect(ratio.assigned_staff).toBe(1);

    // Check in stu(2) (enrolled in northProg)
    const ci = await h("ext_checkin_v1", X.inst, {
      p: { session_id: sessId, student_id: stu(2), notes: "Arrived on time", idempotency_key: "ci-stu2-sess1-001" },
    });
    expect(ci.status).toBe("present");

    // Ordinary attendance mark CANNOT bypass pickup verification
    const bypass = await h("ext_attendance_mark_v1", X.inst, {
      p: { session_id: sessId, student_id: stu(2), status: "checked_out" },
    });
    expect(bypass.denied).toBe("pickup_verification_required");

    // Checkout with unverified arbitrary person MUST be denied
    const unauth = await h("ext_checkout_v1", X.inst, {
      p: { session_id: sessId, student_id: stu(2), verification_method: "guardian_id_check", idempotency_key: "co-unauth-001" },
    });
    expect(unauth.denied).toBe("unauthorised_pickup_person");

    // Add a RESTRICTED pickup alert for stu(2) and verify checkout is blocked
    const restrictedAuth = await h("ext_pickup_auth_save_v1", X.coord, {
      p: {
        student_id: stu(2),
        campus_id: C.north,
        person_name: "Restricted Relative",
        relationship: "uncle",
        restricted: true,
        restriction_note: "Court custody restriction on file",
      },
    });
    const restrictedTry = await h("ext_checkout_v1", X.inst, {
      p: { session_id: sessId, student_id: stu(2), authorisation_id: restrictedAuth.id, idempotency_key: "co-restrict-001" },
    });
    expect(restrictedTry.denied).toBe("restricted_pickup_blocked");

    // Add an active authorised pickup person by guardian 2, then checkout succeeds
    const validAuth = await h("ext_pickup_auth_save_v1", X.parent2, {
      p: {
        student_id: stu(2),
        campus_id: C.north,
        person_name: "Meera Verma",
        relationship: "grandmother",
        phone: "+919800000199",
      },
    });
    authId = validAuth.id;
    const co = await h("ext_checkout_v1", X.inst, {
      p: {
        session_id: sessId,
        student_id: stu(2),
        authorisation_id: authId,
        verification_method: "guardian_id_check",
        id_last4: "4821",
        idempotency_key: "co-valid-001",
      },
    });
    expect(co.attendance.status).toBe("checked_out");
    expect(co.pickup_event.picked_up_by_name).toBe("Meera Verma");

    // Verify M8 student_attendance_records was NOT touched by M35
    const m8Rows = await q(`select count(*)::int as c from public.student_attendance_records where tenant_id = '${A}' and student_id = '${stu(2)}'`);
    expect(m8Rows[0]!.c).toBe(0);

    // Verify ext_pickup_events and ext_audit are append-only
    await expect(db.exec(`delete from public.ext_pickup_events where id = '${co.pickup_event.id}'`)).rejects.toThrow();
    await expect(db.exec(`update public.ext_audit set action = 'tampered' where tenant_id = '${A}'`)).rejects.toThrow();
  });
});

describe("4. M11 Billing Bridge, Maker-Checker Refunds, M18 Queued Notices & M34 Safe Boundary", () => {
  it("enforces maker-checker refund separation and never auto-completes without M11", async () => {
    const enrs = await h("ext_enrolments_list_v1", X.coord);
    const activeEnr = enrs.find((e: Any) => e.status === "active");
    const bill = await h("ext_billing_create_v1", X.coord, {
      p: { enrolment_id: activeEnr.id, discount_paise: 25000, concession_reason: "Sibling concession" },
    });
    expect(bill.billing_status).toBe("unbilled");
    expect(Number(bill.net_paise)).toBe(Number(bill.gross_paise) - 25000);

    // Request refund by coordinator
    const req = await h("ext_billing_refund_request_v1", X.coord, {
      p_billing_id: bill.id,
      p_reason: "Programme session cancelled due to rain",
    });
    expect(req.billing_status).toBe("refund_requested");

    // Self-approval by coordinator MUST be denied
    const selfApp = await h("ext_billing_refund_decide_v1", X.coord, {
      p_billing_id: bill.id,
      p_approve: true,
    });
    expect(selfApp.denied).toBe("self_approval");

    // Finance viewer approves -> status becomes refund_approved (NOT refund_completed)
    const finApp = await h("ext_billing_refund_decide_v1", X.fin, {
      p_billing_id: bill.id,
      p_approve: true,
    });
    expect(finApp.billing_status).toBe("refund_approved");
  });

  it("queues M18 notifications honestly as 'queued' and enforces M34 zero-diagnosis boundary", async () => {
    const progs = await h("ext_programmes_list_v1", X.coord);
    const northProg = progs.find((p: Any) => p.code === "EXT-ROB-01");
    const notif = await h("ext_notify_programme_v1", X.coord, {
      p: {
        programme_id: northProg.id,
        title: "Robotics Showcase Reminder",
        body: "Parents are welcome at 16:45 in STEM Lab B.",
      },
    });
    expect(notif.delivery_status).toBe("queued");

    // Safe M34 operational accommodations check returns only approved instructions (empty array when none)
    const acc = await h("ext_safe_accommodations_v1", X.inst, { p_student_id: stu(2) });
    expect(Array.isArray(acc)).toBe(true);

    // Cross-tenant isolation: tenant B principal sees zero tenant A programmes
    const tenantBList = await h("ext_programmes_list_v1", U.pB, {}, B);
    expect(tenantBList.length).toBe(0);

    // Dashboard, reports, audit, and family overview all execute cleanly
    const dash = await h("ext_dashboard_v1", X.coord);
    expect(Number(dash.published_programmes)).toBeGreaterThanOrEqual(2);
    const rep = await h("ext_report_v1", X.coord, { p_kind: "participation" });
    expect(rep.length).toBeGreaterThanOrEqual(2);
    const audit = await h("ext_audit_list_v1", X.coord, { p_limit: 20 });
    expect(audit.length).toBeGreaterThan(5);
    const fam = await h("ext_family_overview_v1", X.parent2);
    expect(fam.enrolments.length).toBeGreaterThanOrEqual(1);
  });
});
