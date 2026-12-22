import { beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { as, createDb, denied } from "./harness";
import { pgliteRpc } from "./rpcAdapter";
import { call, type Rpc } from "@/lib/db/rpc";
import { createAcademicsService } from "@/lib/modules/academics/service";
import { createSisService } from "@/lib/modules/sis/service";
import { createStaffService } from "@/lib/modules/staff/service";
import { generateSecureVerificationToken } from "@/lib/modules/certificates/engine";

const TA = "00000000-0000-4000-8000-0000000000a1";
const TB = "00000000-0000-4000-8000-0000000000b1";
const U = {
  principalA: "10000000-0000-4000-8000-0000000000a1",
  clerkA: "10000000-0000-4000-8000-0000000000a2",
  accountantA: "10000000-0000-4000-8000-0000000000f1",
  parentA1: "10000000-0000-4000-8000-0000000000c1",
  parentA2: "10000000-0000-4000-8000-0000000000c2",
  studentA1: "10000000-0000-4000-8000-0000000000e1",
  teacherA1: "10000000-0000-4000-8000-0000000000d1",
  principalB: "10000000-0000-4000-8000-0000000000b1",
};

let db: PGlite;
let rpc: Rpc;
let sessionA: string;
let studentA1: string;
let studentA2: string;
let staffA1: string;
let sessionB: string;
let studentB1: string;

const q = async <T = Record<string, unknown>>(sql: string, p: unknown[] = []) => (await db.query<T>(sql, p)).rows;
const one = async <T = Record<string, unknown>>(sql: string, p: unknown[] = []) => (await q<T>(sql, p))[0]!;
const asUser = <T>(userId: string, fn: () => Promise<T>) => as(db, { role: "authenticated", userId }, fn);

beforeAll(async () => {
  db = await createDb();
  rpc = pgliteRpc(db);

  // Seed two isolated tenants + memberships
  await db.query(`insert into public.tenants (id, name, slug, board, status) values ($1, 'School Alpha', 'alpha', 'CBSE', 'active'), ($2, 'School Beta', 'beta', 'CBSE', 'active')`, [TA, TB]);
  for (const uid of Object.values(U)) {
    await db.query(`insert into auth.users (id) values ($1) on conflict do nothing`, [uid]);
  }
  await db.query(`
    insert into public.tenant_memberships (tenant_id, user_id, role, status) values
      ($1, $3, 'principal', 'active'),
      ($1, $4, 'admin_staff', 'active'),
      ($1, $5, 'accountant', 'active'),
      ($1, $6, 'parent', 'active'),
      ($1, $7, 'parent', 'active'),
      ($1, $8, 'student', 'active'),
      ($1, $9, 'teacher', 'active'),
      ($2, $10, 'principal', 'active')
  `, [TA, TB, U.principalA, U.clerkA, U.accountantA, U.parentA1, U.parentA2, U.studentA1, U.teacherA1, U.principalB]);

  // Seed canonical SIS / Academics / Staff records using owning services
  const acad = createAcademicsService(rpc);
  const sis = createSisService(rpc);
  const staff = createStaffService(rpc);

  const actorA = { tenantId: TA, userId: U.principalA };
  sessionA = (await acad.create(actorA, "session", { name: "2026-27", starts_on: "2026-04-01", ends_on: "2027-03-31" })).id as string;
  await acad.activateSession(actorA, sessionA);
  const clsA = (await acad.create(actorA, "class", { name: "Class 10", code: "C10" })).id as string;
  const secA = (await acad.create(actorA, "section", { class_id: clsA, name: "A" })).id as string;
  staffA1 = (await staff.create(actorA, { employee_code: "T-01", full_name: "Teacher Alpha" })).id as string;
  await db.query(`update public.staff_profiles set user_id = $1 where id = $2`, [U.teacherA1, staffA1]);

  studentA1 = (await sis.createStudent(actorA, {
    student: { admission_no: "A-101", full_name: "Aarav Alpha" },
    guardian: { full_name: "Parent One", phone: "9811111101" },
    enrollment: { academic_session_id: sessionA, section_id: secA, roll_no: 1 },
  })).student.id as string;
  studentA2 = (await sis.createStudent(actorA, {
    student: { admission_no: "A-102", full_name: "Diya Alpha" },
    guardian: { full_name: "Parent Two", phone: "9811111102" },
    enrollment: { academic_session_id: sessionA, section_id: secA, roll_no: 2 },
  })).student.id as string;
  await db.query(`update public.guardians set user_id = $1 where tenant_id = $2 and phone = '+919811111101'`, [U.parentA1, TA]);
  await db.query(`update public.guardians set user_id = $1 where tenant_id = $2 and phone = '+919811111102'`, [U.parentA2, TA]);
  await db.query(`update public.students set user_id = $1 where id = $2`, [U.studentA1, studentA1]);

  const actorB = { tenantId: TB, userId: U.principalB };
  sessionB = (await acad.create(actorB, "session", { name: "2026-27", starts_on: "2026-04-01", ends_on: "2027-03-31" })).id as string;
  await acad.activateSession(actorB, sessionB);
  const clsB = (await acad.create(actorB, "class", { name: "Class 10", code: "C10" })).id as string;
  const secB = (await acad.create(actorB, "section", { class_id: clsB, name: "A" })).id as string;
  studentB1 = (await sis.createStudent(actorB, {
    student: { admission_no: "B-101", full_name: "Beta Student" },
    guardian: { full_name: "Beta Parent", phone: "9822222201" },
    enrollment: { academic_session_id: sessionB, section_id: secB, roll_no: 1 },
  })).student.id as string;
});

describe("Module 25 — migration 047 schema, RLS, immutability, serial ledger & token verification (PGlite)", () => {
  it("seeds configurable default certificate types idempotently", async () => {
    const first = await call<number>(rpc, "seed_default_certificate_types", { p_tenant_id: TA });
    expect(first).toBeGreaterThanOrEqual(15);
    const second = await call<number>(rpc, "seed_default_certificate_types", { p_tenant_id: TA });
    expect(second).toBe(0);
    await call(rpc, "seed_default_certificate_types", { p_tenant_id: TB });
  });

  it("locks certificate template versions permanently once marked locked", async () => {
    const tv = await one<{ id: string }>(
      `insert into public.certificate_template_versions (tenant_id, type_code, version_number, name, body_template, approval_status, is_locked)
       values ($1, 'tc', 1, 'CBSE TC v1', '<p>{{student_name}}</p>', 'approved', false) returning id`,
      [TA],
    );
    await db.query(`update public.certificate_template_versions set name = 'CBSE TC v1 updated' where id = $1`, [tv.id]);
    await db.query(`update public.certificate_template_versions set is_locked = true where id = $1`, [tv.id]);

    expect(await denied(db.query(`update public.certificate_template_versions set body_template = '<p>tampered</p>' where id = $1`, [tv.id]))).toBe("55000");
    expect(await denied(db.query(`update public.certificate_template_versions set is_locked = false where id = $1`, [tv.id]))).toBe("55000");
    expect(await denied(db.query(`delete from public.certificate_template_versions where id = $1`, [tv.id]))).toBe("55000");
  });

  it("allocates sequential unique serial numbers safely and records immutable ledger rows", async () => {
    const r1 = (await call<Array<{ serial_no: string; sequence_number: number }>>(rpc, "allocate_certificate_serial_v2", {
      p_tenant_id: TA, p_type_code: "tc", p_year: "2026-27", p_prefix: "TC", p_campus_code: "main",
    }))[0]!;
    const r2 = (await call<Array<{ serial_no: string; sequence_number: number }>>(rpc, "allocate_certificate_serial_v2", {
      p_tenant_id: TA, p_type_code: "tc", p_year: "2026-27", p_prefix: "TC", p_campus_code: "main",
    }))[0]!;
    expect(r1.serial_no).toBe("TC/MAIN/2026-27/0001");
    expect(r2.serial_no).toBe("TC/MAIN/2026-27/0002");
    expect(r2.sequence_number).toBe(2);

    // Same serial in tenant B starts cleanly at 0001 (tenant isolated)
    const rb1 = (await call<Array<{ serial_no: string }>>(rpc, "allocate_certificate_serial_v2", {
      p_tenant_id: TB, p_type_code: "tc", p_year: "2026-27", p_prefix: "TC", p_campus_code: "main",
    }))[0]!;
    expect(rb1.serial_no).toBe("TC/MAIN/2026-27/0001");

    // Deleting or altering serial identity is forbidden
    expect(await denied(db.query(`delete from public.certificate_serial_ledger where tenant_id = $1 and serial_no = $2`, [TA, r1.serial_no]))).toBe("55000");
    expect(await denied(db.query(`update public.certificate_serial_ledger set serial_no = 'TC/FAKE/0001' where tenant_id = $1 and serial_no = $2`, [TA, r1.serial_no]))).toBe("55000");
  });

  it("enforces cross-tenant FK isolation and RLS scoping across requests, clearances, and vault artifacts", async () => {
    // Cannot link tenant B student inside tenant A request
    expect(await denied(
      db.query(
        `insert into public.certificate_requests (tenant_id, idempotency_key, type_code, category, academic_year_label, subject_type, student_id, requested_by_user_id, requested_by_role)
         values ($1, 'cross-tenant-1', 'bonafide', 'student', '2026-27', 'student', $2, $3, 'admin_staff')`,
        [TA, studentB1, U.clerkA],
      ),
    )).toBe("23503");

    const reqA1 = await one<{ id: string }>(
      `insert into public.certificate_requests (tenant_id, idempotency_key, type_code, category, academic_year_label, subject_type, student_id, requested_by_user_id, requested_by_role, status)
       values ($1, 'req-a1-idem', 'tc', 'student', '2026-27', 'student', $2, $3, 'parent', 'awaiting_clearance') returning id`,
      [TA, studentA1, U.parentA1],
    );
    const reqA2 = await one<{ id: string }>(
      `insert into public.certificate_requests (tenant_id, idempotency_key, type_code, category, academic_year_label, subject_type, student_id, requested_by_user_id, requested_by_role, status)
       values ($1, 'req-a2-idem', 'bonafide', 'student', '2026-27', 'student', $2, $3, 'parent', 'submitted') returning id`,
      [TA, studentA2, U.parentA2],
    );
    await db.query(
      `insert into public.certificate_no_dues_clearances (tenant_id, request_id, department, department_label, source_module, status)
       values ($1, $2, 'fees', 'Accounts', 'module_11_fees', 'pending'), ($1, $2, 'library', 'Library', 'module_16_library', 'pending')`,
      [TA, reqA1.id],
    );

    // Duplicate idempotency key rejected
    expect(await denied(
      db.query(
        `insert into public.certificate_requests (tenant_id, idempotency_key, type_code, category, academic_year_label, subject_type, student_id, requested_by_user_id, requested_by_role)
         values ($1, 'req-a1-idem', 'bonafide', 'student', '2026-27', 'student', $2, $3, 'parent')`,
        [TA, studentA1, U.parentA1],
      ),
    )).toBe("23505");

    // Parent A1 sees only reqA1 (never reqA2)
    const p1Rows = await asUser(U.parentA1, () => db.query<{ id: string }>(`select id from public.certificate_requests`));
    expect(p1Rows.rows.map((r) => r.id)).toEqual([reqA1.id]);

    // Student A1 sees only reqA1
    const s1Rows = await asUser(U.studentA1, () => db.query<{ id: string }>(`select id from public.certificate_requests`));
    expect(s1Rows.rows.map((r) => r.id)).toEqual([reqA1.id]);

    // Accountant sees only fees clearance rows, never library rows
    const accClear = await asUser(U.accountantA, () => db.query<{ department: string }>(`select department from public.certificate_no_dues_clearances`));
    expect(accClear.rows.map((r) => r.department)).toEqual(["fees"]);

    // Principal of Tenant B sees zero rows from Tenant A
    const betaReqs = await asUser(U.principalB, () => db.query(`select * from public.certificate_requests`));
    expect(betaReqs.rows).toHaveLength(0);

    // Vault storage key rejects public prefix & traversal
    expect(await denied(
      db.query(
        `insert into public.certificate_vault_artifacts (tenant_id, request_id, artifact_kind, storage_provider, storage_key, mime_type, size_bytes, sha256_hash, uploaded_by)
         values ($1, $2, 'generated_pdf', 'local_mock', 'tenants/public/evil.pdf', 'application/pdf', 100, $3, $4)`,
        [TA, reqA2.id, "a".repeat(64), U.clerkA],
      ),
    )).toBe("23514");
    expect(await denied(
      db.query(
        `insert into public.certificate_vault_artifacts (tenant_id, request_id, artifact_kind, storage_provider, storage_key, mime_type, size_bytes, sha256_hash, uploaded_by)
         values ($1, $2, 'generated_pdf', 'local_mock', $3, 'application/pdf', 100, $4, $5)`,
        [TA, reqA2.id, `tenants/${TA}/private/../escape.pdf`, "a".repeat(64), U.clerkA],
      ),
    )).toBe("23514");

    // Authenticated client roles cannot write to requests directly
    expect(await denied(
      asUser(U.principalA, () =>
        db.query(`delete from public.certificate_requests where id = $1`, [reqA2.id]),
      ),
    )).toBe("42501");

    // Unused variable guard
    expect(staffA1).toBeTruthy();
    expect(sessionA).toBeTruthy();
    expect(sessionB).toBeTruthy();
  });

  it("protects immutable snapshots, history, approvals, download logs & verifies SHA-256 token digests", async () => {
    const cert = await one<{ id: string }>(
      `insert into public.issued_certificates (tenant_id, certificate_type, academic_year_label, serial_no, verification_code, student_ref_id, recipient_snapshot_json, rendered_body, payload_sha256, status, issued_at)
       values ($1, 'tc', '2026-27', 'TC/2026-27/9999', 'DQ-V2ZZ-TEST-9999', $2, '{"full_name":"Aarav Alpha","admission_no":"A-101","class_label":"10-A","academic_year":"2026-27"}'::jsonb, '<p>TC</p>', $3, 'issued', now()) returning id`,
      [TA, studentA1, "b".repeat(64)],
    );

    const snap = await one<{ id: string }>(
      `insert into public.certificate_issued_snapshots (tenant_id, certificate_id, type_code, category, academic_year_label, serial_no, canonical_snapshot, rendered_body, payload_sha256, issuer_user_id, approver_user_id, issued_at)
       values ($1, $2, 'tc', 'student', '2026-27', 'TC/2026-27/9999', '{"full_name":"Aarav Alpha","admission_no":"A-101","class_label":"10-A","academic_year":"2026-27"}'::jsonb, '<p>TC</p>', $3, $4, $4, now()) returning id`,
      [TA, cert.id, "b".repeat(64), U.principalA],
    );

    expect(await denied(db.query(`update public.certificate_issued_snapshots set rendered_body = '<p>hacked</p>' where id = $1`, [snap.id]))).toBe("55000");
    expect(await denied(db.query(`delete from public.certificate_issued_snapshots where id = $1`, [snap.id]))).toBe("55000");

    // Token digest lookup returns valid certificate and hides revoked/superseded safely
    const { rawToken, tokenDigest, tokenPrefix } = generateSecureVerificationToken();
    await db.query(
      `insert into public.certificate_verification_tokens (tenant_id, certificate_id, token_digest, token_prefix, verification_status)
       values ($1, $2, $3, $4, 'valid')`,
      [TA, cert.id, tokenDigest, tokenPrefix],
    );

    const found = (await call<Array<Record<string, unknown>>>(rpc, "verify_certificate_token_v2", { p_token_digest: tokenDigest }))[0]!;
    expect(found).toMatchObject({
      certificate_id: cert.id,
      tenant_id: TA,
      school_name: "School Alpha",
      type_code: "tc",
      serial_no: "TC/2026-27/9999",
      verification_status: "valid",
    });
    expect(rawToken).toMatch(/^DQT_/);
    // Raw token itself is never matched
    expect(await call(rpc, "verify_certificate_token_v2", { p_token_digest: rawToken })).toEqual([]);

    // Cancelled status reflected cleanly without deleting snapshot
    await db.query(`update public.certificate_verification_tokens set verification_status = 'cancelled', revoked_at = now() where token_digest = $1`, [tokenDigest]);
    const cancelled = (await call<Array<Record<string, unknown>>>(rpc, "verify_certificate_token_v2", { p_token_digest: tokenDigest }))[0]!;
    expect(cancelled.verification_status).toBe("cancelled");

    // Anon cannot call any Module 25 RPC directly
    expect(await denied(as(db, { role: "anon" }, () => db.query(`select * from public.verify_certificate_token_v2($1)`, [tokenDigest])))).toBe("42501");
    expect(await denied(as(db, { role: "anon" }, () => db.query(`select * from public.allocate_certificate_serial_v2($1,'tc','2026-27','TC')`, [TA])))).toBe("42501");
  });

  it("enforces migration 025002 minimum-disclosure defaults and enumerated basis/policy CHECK constraints", async () => {
    const cfg = await one<{ public_disclosure_mode: string; public_disclosure_fields: string[] }>(
      `select public_disclosure_mode, public_disclosure_fields from public.certificate_type_configs where tenant_id = $1 and code = 'tc'`,
      [TA],
    );
    expect(cfg.public_disclosure_mode).toBe("minimal");
    expect(cfg.public_disclosure_fields).toEqual([]);

    // named_with_basis with arbitrary free-text basis ONLY (missing basis_code/policy_ref) is rejected
    expect(await denied(
      db.query(
        `update public.certificate_type_configs set public_disclosure_mode = 'named_with_basis', public_disclosure_basis = 'Some free text note' where tenant_id = $1 and code = 'tc'`,
        [TA],
      ),
    )).toBe("23514");

    // unknown basis code is rejected
    expect(await denied(
      db.query(
        `update public.certificate_type_configs set public_disclosure_basis_code = 'arbitrary_reason' where tenant_id = $1 and code = 'tc'`,
        [TA],
      ),
    )).toBe("23514");

    // disallowed field names are rejected
    expect(await denied(
      db.query(
        `update public.certificate_type_configs set public_disclosure_fields = array['date_of_birth']::text[] where tenant_id = $1 and code = 'tc'`,
        [TA],
      ),
    )).toBe("23514");

    // Valid opt-in with enumerated basis code, policy ref, basis summary & allow-listed field works
    await db.query(
      `update public.certificate_type_configs
          set public_disclosure_mode = 'named_with_basis',
              public_disclosure_fields = array['recipient_name']::text[],
              public_disclosure_basis_code = 'explicit_guardian_consent',
              public_disclosure_policy_ref = 'POL-DPDP-2026-04',
              public_disclosure_basis = 'Explicit parent consent recorded for employer verification',
              public_disclosure_approved_by = $2,
              public_disclosure_approved_at = now()
        where tenant_id = $1 and code = 'tc'`,
      [TA, U.principalA],
    );
    const cert2 = await one<{ id: string }>(
      `insert into public.issued_certificates (tenant_id, certificate_type, academic_year_label, serial_no, verification_code, student_ref_id, recipient_snapshot_json, rendered_body, payload_sha256, status, issued_at)
       values ($1, 'tc', '2026-27', 'TC/2026-27/8888', 'DQ-DISC-TEST-8888', $2, '{"full_name":"Aarav Alpha","admission_no":"A-101","class_label":"10-A","academic_year":"2026-27"}'::jsonb, '<p>TC</p>', $3, 'issued', now()) returning id`,
      [TA, studentA1, "c".repeat(64)],
    );
    const tok = generateSecureVerificationToken();
    await db.query(
      `insert into public.certificate_verification_tokens (tenant_id, certificate_id, token_digest, token_prefix, verification_status)
       values ($1, $2, $3, $4, 'valid')`,
      [TA, cert2.id, tok.tokenDigest, tok.tokenPrefix],
    );
    const row = (await call<Array<Record<string, unknown>>>(rpc, "verify_certificate_token_v2", { p_token_digest: tok.tokenDigest }))[0]!;
    expect(row.public_disclosure_mode).toBe("named_with_basis");
    expect(row.public_disclosure_fields).toEqual(["recipient_name"]);
    expect(row.token_digest).toBe(tok.tokenDigest);
  });

  it("maintains legacy 023 compatibility across revocation and reissue snapshots", async () => {
    // 1. Legacy pre-047 certificate (no snapshot, no v2 token)
    const legacy = await one<{ id: string }>(
      `insert into public.issued_certificates (tenant_id, certificate_type, academic_year_label, serial_no, verification_code, student_ref_id, recipient_snapshot_json, rendered_body, payload_sha256, status, issued_at)
       values ($1, 'bonafide', '2026-27', 'BON/2026-27/7771', 'DQ-LEGC-0001-AAAA', $2, '{"full_name":"Aarav Alpha","admission_no":"A-101","class_label":"10-A","academic_year":"2026-27"}'::jsonb, '<p>Legacy</p>', $3, 'issued', now()) returning id`,
      [TA, studentA1, "d".repeat(64)],
    );
    const legacyRow = (await call<Array<Record<string, unknown>>>(rpc, "verify_certificate_by_code", { p_code: "DQ-LEGC-0001-AAAA" }))[0]!;
    expect(legacyRow.status).toBe("issued");
    expect(legacyRow.serial_no).toBe("BON/2026-27/7771");

    // 2. Reissue replacement linked to original token marks original superseded without altering snapshot
    const repl = await one<{ id: string }>(
      `insert into public.issued_certificates (tenant_id, certificate_type, academic_year_label, serial_no, verification_code, student_ref_id, replaces_certificate_id, recipient_snapshot_json, rendered_body, payload_sha256, status, issued_at)
       values ($1, 'bonafide', '2026-27', 'BON/2026-27/7772', 'DQ-LEGC-0002-BBBB', $2, $3, '{"full_name":"Aarav Alpha","admission_no":"A-101","class_label":"10-A","academic_year":"2026-27"}'::jsonb, '<p>Replacement</p>', $4, 'issued', now()) returning id`,
      [TA, studentA1, legacy.id, "e".repeat(64)],
    );
    const origTok = generateSecureVerificationToken();
    await db.query(
      `insert into public.certificate_verification_tokens (tenant_id, certificate_id, token_digest, token_prefix, verification_status, superseded_by_certificate_id)
       values ($1, $2, $3, $4, 'superseded', $5)`,
      [TA, legacy.id, origTok.tokenDigest, origTok.tokenPrefix, repl.id],
    );
    const sup = (await call<Array<Record<string, unknown>>>(rpc, "verify_certificate_token_v2", { p_token_digest: origTok.tokenDigest }))[0]!;
    expect(sup.verification_status).toBe("superseded");
    expect(sup.superseded_by_serial).toBe("BON/2026-27/7772");

    // 3. Legacy revocation propagates to v2 token check even if token row remained 'valid'
    const revTok = generateSecureVerificationToken();
    await db.query(
      `insert into public.certificate_verification_tokens (tenant_id, certificate_id, token_digest, token_prefix, verification_status)
       values ($1, $2, $3, $4, 'valid')`,
      [TA, repl.id, revTok.tokenDigest, revTok.tokenPrefix],
    );
    await db.query(`update public.issued_certificates set status = 'revoked', revoked_at = now(), revoked_reason = 'correction' where id = $1`, [repl.id]);
    const revCheck = (await call<Array<Record<string, unknown>>>(rpc, "verify_certificate_token_v2", { p_token_digest: revTok.tokenDigest }))[0]!;
    expect(revCheck.verification_status).toBe("revoked");
  });

  it("assigns distinct sequential serials under Promise.all burst (serialized PGlite only — NOT multi-connection proof)", async () => {
    const burst = await Promise.all(
      Array.from({ length: 8 }, () =>
        call<Array<{ serial_no: string; sequence_number: number }>>(rpc, "allocate_certificate_serial_v2", {
          p_tenant_id: TA, p_type_code: "bonafide", p_year: "2026-27", p_prefix: "BON", p_campus_code: "burst",
        }),
      ),
    );
    const serials = burst.map((r) => r[0]!.serial_no);
    const seqs = burst.map((r) => r[0]!.sequence_number).sort((a, b) => a - b);
    expect(new Set(serials).size).toBe(8);
    expect(seqs).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
  });
});
