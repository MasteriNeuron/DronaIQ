/**
 * Synthetic Module 16 fixture. It talks to the database through an executor so the same scenarios run on PGlite (single connection)
 * and on a real PostgreSQL server (separate connections, for the concurrency tests). Synthetic data only.
 */
export interface Exec {
  q<T = Record<string, unknown>>(sql: string, p?: unknown[]): Promise<T[]>;
}

export const TA = "00000000-0000-4000-8000-0000000016a1";
export const TB = "00000000-0000-4000-8000-0000000016b1";
export const U = {
  principal: "10000000-0000-4000-8000-0000000016a1", principal2: "10000000-0000-4000-8000-0000000016a2",
  admin: "10000000-0000-4000-8000-0000000016a3", accountant: "10000000-0000-4000-8000-0000000016a4",
  teacher: "10000000-0000-4000-8000-0000000016d1",
  student1: "10000000-0000-4000-8000-0000000016e1", student2: "10000000-0000-4000-8000-0000000016e2",
  parent1: "10000000-0000-4000-8000-0000000016c1", parent2: "10000000-0000-4000-8000-0000000016c2", stranger: "10000000-0000-4000-8000-0000000016c9",
  principalB: "10000000-0000-4000-8000-0000000016b1", adminB: "10000000-0000-4000-8000-0000000016b2",
};
export const S = {
  s1: "20000000-0000-4000-8000-000000000a01", s2: "20000000-0000-4000-8000-000000000a02", s3: "20000000-0000-4000-8000-000000000a03",
  s4: "20000000-0000-4000-8000-000000000a04", s5: "20000000-0000-4000-8000-000000000a05", s6: "20000000-0000-4000-8000-000000000a06", sB: "20000000-0000-4000-8000-000000000b01",
};
export const STAFF_T = "30000000-0000-4000-8000-000000000a01";
export const dayIn = (d: number) => new Date(Date.now() + d * 86_400_000).toISOString().slice(0, 10);

export type Row = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

export async function seedLib(x: Exec) {
  await x.q(`insert into auth.users (id) values ${Object.values(U).map((u) => `('${u}')`).join(",")} on conflict do nothing`);
  await x.q(`insert into public.tenants (id, slug, board, name) values ('${TA}', 'school-a', 'CBSE', 'School A'), ('${TB}', 'school-b', 'CBSE', 'School B')`);
  await x.q(`insert into public.tenant_memberships (tenant_id, user_id, role, status) values
    ('${TA}', '${U.principal}', 'principal', 'active'), ('${TA}', '${U.principal2}', 'principal', 'active'), ('${TA}', '${U.admin}', 'admin_staff', 'active'), ('${TA}', '${U.accountant}', 'accountant', 'active'),
    ('${TA}', '${U.teacher}', 'teacher', 'active'), ('${TA}', '${U.student1}', 'student', 'active'), ('${TA}', '${U.student2}', 'student', 'active'),
    ('${TA}', '${U.parent1}', 'parent', 'active'), ('${TA}', '${U.parent2}', 'parent', 'active'), ('${TA}', '${U.stranger}', 'parent', 'active'),
    ('${TB}', '${U.principalB}', 'principal', 'active'), ('${TB}', '${U.adminB}', 'admin_staff', 'active')`);
  await x.q(`insert into public.students (id, tenant_id, admission_no, full_name, class_label, status, user_id) values
    ('${S.s1}', '${TA}', 'A-001', 'Synthetic Child One', '5', 'active', '${U.student1}'), ('${S.s2}', '${TA}', 'A-002', 'Synthetic Child Two', '7', 'active', '${U.student2}'),
    ('${S.s3}', '${TA}', 'A-003', 'Synthetic Child Three', '3', 'active', null), ('${S.s4}', '${TA}', 'A-004', 'Synthetic Child Four', '9', 'active', null),
    ('${S.s5}', '${TA}', 'A-005', 'Synthetic Child Five', '9', 'active', null), ('${S.s6}', '${TA}', 'A-006', 'Synthetic Child Six', '9', 'active', null),
    ('${S.sB}', '${TB}', 'B-001', 'Synthetic Child B', '5', 'active', null)`);
  await x.q(`insert into public.staff_profiles (id, tenant_id, user_id, employee_code, full_name) values ('${STAFF_T}', '${TA}', '${U.teacher}', 'E-1', 'Synthetic Teacher')`);
  // parent1 is a linked guardian of s1; parent2 has a link row only on s2 (the audit's "bare link" case); stranger has none
  await x.q(`insert into public.guardians (id, tenant_id, user_id, full_name, phone) values
    ('40000000-0000-4000-8000-000000000a01', '${TA}', '${U.parent1}', 'Synthetic Guardian One', '+919800000001'),
    ('40000000-0000-4000-8000-000000000a02', '${TA}', '${U.parent2}', 'Synthetic Guardian Two', '+919800000002')`);
  await x.q(`insert into public.student_guardians (tenant_id, student_id, guardian_id, relationship, is_primary) values
    ('${TA}', '${S.s1}', '40000000-0000-4000-8000-000000000a01', 'father', true), ('${TA}', '${S.s2}', '40000000-0000-4000-8000-000000000a02', 'mother', true)`);
}

/** Calls public.<fn> with named arguments (all passed as text parameters; Postgres resolves the types from the function signature). */
export function lib(x: Exec) {
  const call = async (fn: string, args: Record<string, unknown>): Promise<Row> => {
    const keys = Object.keys(args);
    const sql = `select public.${fn}(${keys.map((k, i) => `${k} => $${i + 1}`).join(", ")}) as r`;
    const rows = await x.q<{ r: unknown }>(sql, keys.map((k) => {
      const v = args[k];
      const isObjArr = Array.isArray(v) && v.length > 0 && typeof v[0] === "object" && v[0] !== null;
      return v !== null && typeof v === "object" && (!Array.isArray(v) || isObjArr) ? JSON.stringify(v) : v;
    }));
    return rows[0]?.r as Row;
  };
  const A = (actor: string, extra: Record<string, unknown> = {}) => ({ p_tenant_id: TA, p_actor_id: actor, ...extra });
  let n = 0;
  const key = (p = "k") => `${p}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}-${++n}`;
  const f = {
    call, A, key,
    async one<T = Row>(sql: string, p: unknown[] = []) { return (await x.q<T>(sql, p))[0]!; },
    async book(o: { copies?: number; title?: string; category?: string; reference?: boolean; tenant?: string } = {}) {
      const r = await x.q<{ id: string }>(`insert into public.library_books (tenant_id, title, author, category, total_copies, available_copies, is_reference_only)
        values ($1, $2, 'Synthetic Author', $3, $4, $4, $5) returning id`, [o.tenant ?? TA, o.title ?? `Synthetic Book ${key("t")}`, o.category ?? "fiction", o.copies ?? 3, o.reference ?? false]);
      return r[0]!.id;
    },
    async copies(book: string) { return x.q<Row>(`select * from public.library_copies where book_id = $1 order by accession_no`, [book]); },
    async accessions(book: string, status = "available") { return (await x.q<{ accession_no: string }>(`select accession_no from public.library_copies where book_id = $1 and status = $2 order by accession_no`, [book, status])).map((r) => r.accession_no); },
    async bookRow(book: string) { return f.one(`select * from public.library_books where id = $1`, [book]); },
    async issue(book: string, o: { actor?: string; student?: string | null; staff?: string | null; accession?: string; due?: number; key?: string; max?: number | null; reservation?: string | null } = {}) {
      const student = o.student === undefined ? S.s1 : o.student;
      const accession = o.accession ?? (await f.accessions(book))[0];
      return call("library_issue_v1", A(o.actor ?? U.admin, { p_book_id: book, p_borrower_type: student ? "student" : "staff", p_student_id: student, p_staff_id: o.staff ?? null,
        p_accession_no: accession, p_due_on: dayIn(o.due ?? 7), p_idempotency_key: o.key ?? key("issue"), p_reservation_id: o.reservation ?? null, p_max_active_loans: o.max ?? null }));
    },
    ret: (loan: string, o: { actor?: string; status?: string; date?: string | null } = {}) =>
      call("library_return_v1", A(o.actor ?? U.admin, { p_loan_id: loan, p_return_status: o.status ?? "returned", p_return_date: o.date ?? null })),
    async setAdapter(k: string, status: string, config: Row = {}) {
      return call("library_adapter_set_v1", A(U.principal, { p_key: k, p_status: status, p_contract_version: "v1", p_config: config, p_note: "synthetic test" }));
    },
  };
  return f;
}

/** A stand-in for Module 4's contract. The real function lives on the Module 4 branch and is not in this baseline. */
export const GUARDIAN_DOUBLE = `
  create or replace function public.authorize_guardian_access(p_tenant_id uuid, p_actor_user_id uuid, p_student_id uuid, p_category text, p_purpose text) returns jsonb
  language sql stable as $$
    select jsonb_build_object('allowed', p_actor_user_id <> '${U.parent2}'::uuid and p_category = 'homework') $$;`;
