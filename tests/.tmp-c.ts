import { createDb } from "./db/harness";
const db = await createDb();
for (const t of ["staff_profiles","staff_leave_requests","payroll_runs","teacher_substitutions","guardians","student_guardians","students","sections","classes","academic_sessions","timetable_slots"]) {
  const r = await db.query<{c:string}>(`select string_agg(column_name||case when column_default is not null then '=' else '' end, ',') c from information_schema.columns where table_schema='public' and table_name=$1 and is_nullable='NO'`, [t]);
  console.log(t, r.rows[0]?.c);
}
