import type { PGlite } from "@electric-sql/pglite";

/** Fixed synthetic ids. Nothing here is real data. */
const id = (kind: string, n: number) => `${kind}0000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
export const T = { A: id("a", 1), B: id("a", 2), C: id("a", 3) };
export const U = {
  pA: id("b", 1),        // principal of A, school-wide
  pA2: id("b", 2),       // second principal of A, school-wide (the checker)
  cpMain: id("b", 3),    // principal of A scoped to the main campus only
  office: id("b", 4),    // admin_staff of A
  teacher: id("b", 5),   // teacher of A
  acct: id("b", 6),      // accountant of A
  parent: id("b", 7),    // parent in A
  legacy: id("b", 8),    // staff in A with only a free-text campus label
  newbie: id("b", 9),    // staff in A with no campus rows
  pB: id("b", 10), pC: id("b", 11),
  owner1: id("c", 1), owner2: id("c", 2), tAdmin: id("c", 3), tAnalyst: id("c", 4), outsider: id("c", 5),
  platform: id("c", 9), owner9: id("c", 10),
};
export const MEM = { pA: id("d", 1), pA2: id("d", 2), cpMain: id("d", 3), office: id("d", 4), teacher: id("d", 5), acct: id("d", 6), parent: id("d", 7), legacy: id("d", 8), newbie: id("d", 9), pB: id("d", 10), pC: id("d", 11) };
export const C = { main: id("e", 1), north: id("e", 2), south: id("e", 3), bMain: id("e", 4) };
const stu = (kind: string, n: number) => `${kind}${String(n).padStart(7, "0")}-0000-4000-8000-0000000000f1`;

/**
 * Schools A (two active campuses plus a draft one), B (3 students) and C (11 students), staff in every shape, and two trusts of people.
 * School A: 12 students at main, 4 at north, so main passes the default minimum group size of 10 and north does not.
 */
export async function seedMulticampus(db: PGlite) {
  await db.exec(`
    insert into auth.users (id) values ${Object.values(U).map((u) => `('${u}')`).join(",")};
    insert into public.tenants (id, slug, board, name, status) values
      ('${T.A}', 'school-a', 'CBSE', 'School A', 'active'), ('${T.B}', 'school-b', 'ICSE', 'School B', 'active'), ('${T.C}', 'school-c', 'CBSE', 'School C', 'active');
    insert into public.tenant_memberships (id, tenant_id, user_id, role, status) values
      ('${MEM.pA}', '${T.A}', '${U.pA}', 'principal', 'active'), ('${MEM.pA2}', '${T.A}', '${U.pA2}', 'principal', 'active'),
      ('${MEM.cpMain}', '${T.A}', '${U.cpMain}', 'principal', 'active'), ('${MEM.office}', '${T.A}', '${U.office}', 'admin_staff', 'active'),
      ('${MEM.teacher}', '${T.A}', '${U.teacher}', 'teacher', 'active'), ('${MEM.acct}', '${T.A}', '${U.acct}', 'accountant', 'active'),
      ('${MEM.parent}', '${T.A}', '${U.parent}', 'parent', 'active'), ('${MEM.legacy}', '${T.A}', '${U.legacy}', 'admin_staff', 'active'),
      ('${MEM.newbie}', '${T.A}', '${U.newbie}', 'admin_staff', 'active'),
      ('${MEM.pB}', '${T.B}', '${U.pB}', 'principal', 'active'), ('${MEM.pC}', '${T.C}', '${U.pC}', 'principal', 'active');
    insert into public.platform_admins (user_id, email) values ('${U.platform}', 'platform@example.test');
    -- campuses of A, inserted directly (the RPCs are tested separately)
    insert into public.campuses (id, tenant_id, code, name, status, is_primary, student_capacity) values
      ('${C.main}', '${T.A}', 'main', 'Main Campus', 'active', true, 20), ('${C.north}', '${T.A}', 'north', 'North Campus', 'active', false, 10),
      ('${C.south}', '${T.A}', 'south', 'South Campus', 'draft', false, null),
      ('${C.bMain}', '${T.B}', 'main', 'B Main', 'active', true, null);
    insert into public.membership_scopes (tenant_id, membership_id, kind, ref_id, ref_label) values
      ('${T.A}', '${MEM.pA}', 'campus', null, '*'), ('${T.A}', '${MEM.pA2}', 'campus', null, '*'),
      ('${T.A}', '${MEM.cpMain}', 'campus', '${C.main}', null),
      ('${T.A}', '${MEM.legacy}', 'campus', null, 'North Block');
    insert into public.membership_scopes (tenant_id, membership_id, kind, ref_id, designation) values ('${T.A}', '${MEM.office}', 'campus', '${C.north}', 'receptionist');
  `);
  // 12 students at main, 4 at north, 1 unplaced (A); 3 (B); 11 (C)
  const rows: string[] = [];
  for (let n = 1; n <= 17; n++) rows.push(`('${stu("a", n)}', '${T.A}', 'A-${n}', 'Synthetic ${n}', '5', 'active')`);
  for (let n = 1; n <= 3; n++) rows.push(`('${stu("b", n)}', '${T.B}', 'B-${n}', 'Synthetic B${n}', '5', 'active')`);
  for (let n = 1; n <= 11; n++) rows.push(`('${stu("c", n)}', '${T.C}', 'C-${n}', 'Synthetic C${n}', '5', 'active')`);
  await db.exec(`insert into public.students (id, tenant_id, admission_no, full_name, class_label, status) values ${rows.join(",")};`);
  const place: string[] = [];
  for (let n = 1; n <= 12; n++) place.push(`('${T.A}', '${stu("a", n)}', '${C.main}', '2026-04-01')`);
  for (let n = 13; n <= 16; n++) place.push(`('${T.A}', '${stu("a", n)}', '${C.north}', '2026-04-01')`);
  await db.exec(`insert into public.student_campus_placements (tenant_id, student_id, campus_id, valid_from) values ${place.join(",")};`);
  // attendance: main = 20 present of 24 rows, north = 4 present of 8; fees: main billed 1,200,000 paid 900,000; north billed 400,000 paid 100,000
  const att: string[] = [];
  for (let n = 1; n <= 12; n++) { att.push(`('${T.A}', '${stu("a", n)}', '2026-06-10', '${n <= 10 ? "present" : "absent"}')`, `('${T.A}', '${stu("a", n)}', '2026-06-11', '${n <= 10 ? "present" : "absent"}')`); }
  for (let n = 13; n <= 16; n++) { att.push(`('${T.A}', '${stu("a", n)}', '2026-06-10', 'present')`, `('${T.A}', '${stu("a", n)}', '2026-06-11', 'absent')`); }
  await db.exec(`insert into public.attendance_daily (tenant_id, student_id, day, status) values ${att.join(",")};`);
  const inv: string[] = [];
  for (let n = 1; n <= 12; n++) inv.push(`('${T.A}', '${stu("a", n)}', 'INV-M${n}', 'Q1', '2026-06-30', 100000, ${n <= 9 ? 100000 : 0}, '${n <= 9 ? "paid" : "open"}', '2026-04-15T09:00:00Z')`);
  for (let n = 13; n <= 16; n++) inv.push(`('${T.A}', '${stu("a", n)}', 'INV-N${n}', 'Q1', '2026-06-30', 100000, ${n === 13 ? 100000 : 0}, '${n === 13 ? "paid" : "open"}', '2026-04-15T09:00:00Z')`);
  await db.exec(`insert into public.student_invoices (tenant_id, student_id, invoice_no, period_label, due_date, gross_paise, paid_paise, status, created_at) values ${inv.join(",")};`);
  // school B and C: placed on one campus each
  await db.exec(`
    insert into public.campuses (id, tenant_id, code, name, status, is_primary, student_capacity) values ('${id("e", 5)}', '${T.C}', 'main', 'C Main', 'active', true, 12);
    insert into public.student_campus_placements (tenant_id, student_id, campus_id, valid_from)
      select '${T.C}', id, '${id("e", 5)}', '2026-04-01' from public.students where tenant_id = '${T.C}';
    insert into public.student_campus_placements (tenant_id, student_id, campus_id, valid_from)
      select '${T.B}', id, '${C.bMain}', '2026-04-01' from public.students where tenant_id = '${T.B}';
  `);
  return { stu: (n: number) => stu("a", n), stuB: (n: number) => stu("b", n), stuC: (n: number) => stu("c", n), cMain: id("e", 5) };
}

export const NOW = "2026-06-15T10:00:00Z";
