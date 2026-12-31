import { createHash } from "node:crypto";
import { chunkDocumentText } from "@/lib/modules/chatbot/rag-engine";
import { CBSE_8_POINT_SCALE, computeReportCardHash, computeStudentTermResult } from "@/lib/modules/exams/engine";

/**
 * Nalanda Public Academy (Demo): an Indian CBSE school in Lucknow with enough connected records for every module to show something real.
 * Everything is a pure function of `today`, with deterministic ids, so running the seeder again updates the same rows instead of adding more.
 */
export const DEMO_SLUG = "nalanda-demo";
export const DEMO_NAME = "Nalanda Public Academy (Demo)";
export const DEMO_SESSION = "2026-27";

export type Row = Record<string, unknown>;

/** A valid, stable UUID for a label, so a re-run addresses the same row. */
export function demoId(label: string): string {
  const h = createHash("sha1").update(`${DEMO_SLUG}:${label}`).digest("hex");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-5${h.slice(13, 16)}-${((parseInt(h.slice(16, 18), 16) & 0x3f) | 0x80).toString(16).padStart(2, "0")}${h.slice(18, 20)}-${h.slice(20, 32)}`;
}
const I = (...parts: Array<string | number>) => demoId(parts.join(":"));
const hashNum = (s: string) => parseInt(createHash("sha1").update(s).digest("hex").slice(0, 8), 16);

export const IST_MS = 5.5 * 3600_000;
export const istDate = (d: Date) => new Date(d.getTime() + IST_MS).toISOString().slice(0, 10);
export const addDays = (ymd: string, n: number) => new Date(Date.parse(`${ymd}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
export const isoWeekday = (ymd: string) => { const d = new Date(`${ymd}T00:00:00Z`).getUTCDay(); return d === 0 ? 7 : d; };
/** The `n` most recent school days (Monday to Saturday) before today, newest first. */
export function lastSchoolDays(today: string, n: number): string[] {
  const out: string[] = []; let d = addDays(today, -1);
  while (out.length < n) { if (isoWeekday(d) !== 7) out.push(d); d = addDays(d, -1); }
  return out;
}
/** A school day (not Sunday) between 2 and 6 days ahead: the day the staff-leave cluster falls on. */
export function leaveClusterDate(today: string): string {
  for (let k = 3; k <= 6; k++) { const d = addDays(today, k); if (isoWeekday(d) !== 7) return d; }
  return addDays(today, 3);
}

export const DEMO_USERS = [
  { key: "principal", email: "principal@nalanda-demo.dronaiq.in", role: "principal", name: "Dr. Meenakshi Verma" },
  { key: "teacher", email: "teacher@nalanda-demo.dronaiq.in", role: "teacher", name: "Sunil Tiwari" },
  { key: "parent", email: "parent@nalanda-demo.dronaiq.in", role: "parent", name: "Rakesh Sharma" },
  { key: "student", email: "student@nalanda-demo.dronaiq.in", role: "student", name: "Aarav Sharma" },
] as const;
export type DemoUserKey = (typeof DEMO_USERS)[number]["key"];

const CLASSES = [{ key: "5", name: "Class 5", code: "C5" }, { key: "8", name: "Class 8", code: "C8" }, { key: "9", name: "Class 9", code: "C9" }] as const;
const SECTIONS = [{ key: "5B", cls: "5", name: "B" }, { key: "8A", cls: "8", name: "A" }, { key: "9A", cls: "9", name: "A" }] as const;
const SUBJECTS = [{ key: "ENG", name: "English", code: "ENG" }, { key: "HIN", name: "Hindi", code: "HIN" }, { key: "MAT", name: "Mathematics", code: "MATH" }, { key: "SCI", name: "Science", code: "SCI" }, { key: "SST", name: "Social Science", code: "SST" }, { key: "CS", name: "Computer Science", code: "CS" }] as const;
const STAFF = ["Sunil Tiwari", "Anjali Mishra", "Rohit Srivastava", "Pooja Yadav", "Imran Ansari", "Neha Pandey", "Vikas Dubey", "Shalini Gupta", "Arvind Chauhan", "Kavita Rastogi"];

// 15 students: 8-A (8), 5-B (4), 9-A (3)
const STUDENTS: Array<{ key: string; name: string; sec: "5B" | "8A" | "9A"; gender: "male" | "female"; guardian: string }> = [
  { key: "aarav", name: "Aarav Sharma", sec: "8A", gender: "male", guardian: "Rakesh Sharma" }, { key: "kabir", name: "Kabir Singh", sec: "8A", gender: "male", guardian: "Harpreet Singh" },
  { key: "ishita", name: "Ishita Verma", sec: "8A", gender: "female", guardian: "Alok Verma" }, { key: "mohd", name: "Mohd Zaid Khan", sec: "8A", gender: "male", guardian: "Farhan Khan" },
  { key: "ananya", name: "Ananya Mishra", sec: "8A", gender: "female", guardian: "Sandeep Mishra" }, { key: "vihaan", name: "Vihaan Gupta", sec: "8A", gender: "male", guardian: "Manoj Gupta" },
  { key: "priya", name: "Priya Yadav", sec: "8A", gender: "female", guardian: "Ramesh Yadav" }, { key: "devansh", name: "Devansh Tripathi", sec: "8A", gender: "male", guardian: "Piyush Tripathi" },
  { key: "diya", name: "Diya Sharma", sec: "5B", gender: "female", guardian: "Rakesh Sharma" }, { key: "arjun", name: "Arjun Pandey", sec: "5B", gender: "male", guardian: "Rajeev Pandey" },
  { key: "saanvi", name: "Saanvi Srivastava", sec: "5B", gender: "female", guardian: "Neeraj Srivastava" }, { key: "ayaan", name: "Ayaan Ansari", sec: "5B", gender: "male", guardian: "Salman Ansari" },
  { key: "riya", name: "Riya Agarwal", sec: "9A", gender: "female", guardian: "Vivek Agarwal" }, { key: "yash", name: "Yash Dwivedi", sec: "9A", gender: "male", guardian: "Anil Dwivedi" },
  { key: "tanvi", name: "Tanvi Rastogi", sec: "9A", gender: "female", guardian: "Deepak Rastogi" },
];

const KNOWLEDGE: Array<{ key: string; title: string; category: string; audience: "public" | "students_parents" | "staff_only"; text: string }> = [
  { key: "admissions", title: "Admissions FAQ", category: "admissions", audience: "public", text: "Admissions to Nalanda Public Academy are open from December to March for the next academic session, Nursery to Class 9. Parents submit the online inquiry form on the school website; the admissions desk calls within two working days to schedule an interaction and campus visit. Documents required at enrolment: birth certificate, previous school transfer certificate (Class 2 onwards), last report card, Aadhaar of the child as per the CBSE norms, and four passport photographs. The school follows the CBSE curriculum and is open to all communities; seats under the RTE quota are filled as per the Uttar Pradesh government guidelines." },
  { key: "fees", title: "Fee and Transport Policy", category: "fee_policy", audience: "students_parents", text: "School fees are charged in two terms. Term 1 covers April to September and is due on 10 April; Term 2 covers October to March and is due on 10 October. A late fee of Rs 500 applies after the 15th of the due month. Fees can be paid by UPI, bank transfer, cheque or cash at the school accounts office between 9 am and 1 pm. A sibling discount of 5 percent on tuition applies to the second child. School bus transport is charged separately by distance slab and is payable with each term. Receipts are issued for every payment and can be printed from the parent portal." },
  { key: "handbook", title: "School Timings and Uniform Handbook", category: "handbook", audience: "public", text: "School timings are 8:00 am to 2:30 pm from Monday to Friday and 8:00 am to 12:30 pm on Saturdays; the school remains closed on Sundays. Gates open at 7:40 am and the office closes at 5:00 pm. The summer uniform is a white shirt with navy trousers or skirt, and black shoes. The winter uniform adds a navy blazer. House colours are worn on Wednesdays and during sports week. Students must carry their diary and identity card every day. Mobile phones are not allowed in the classroom." },
  { key: "leave", title: "Staff Leave SOP", category: "general", audience: "staff_only", text: "Staff apply for leave through the staff portal at least three working days in advance, except for sick leave. Casual leave is limited to twelve days a year and cannot be clubbed with vacations without the principal's approval. When three or more teachers are on approved leave on the same day, the academic coordinator arranges substitutes before the previous school day ends, and the substitute list is recorded in the timetable module. Leave cannot be approved by the applicant's own reporting teacher alone; the principal or the administrative officer approves all leave." },
];

export interface DemoPlan {
  today: string; leaveDate: string;
  ids: { tenantSlug: string; session: string; fy: string };
  academics: { sessions: Row[]; classes: Row[]; sections: Row[]; subjects: Row[]; classSubjects: Row[] };
  people: { staff: Row[]; teacherAssignments: Row[]; students: Row[]; guardians: Row[]; studentGuardians: Row[]; enrollments: Row[] };
  school: { slots: Row[]; attendanceSessions: Row[]; attendanceRecords: Row[]; homework: Row[]; calendar: Row[]; announcements: Row[] };
  exams: { gradingScale: Row; terms: Row[]; schedules: Row[]; marks: Row[]; reportCards: Row[] };
  fees: { structures: Row[]; invoices: Row[]; payments: Row[]; allocations: Row[] };
  ops: { leaves: Row[]; substitutions: Row[]; items: Row[]; transactions: Row[]; books: Row[]; loans: Row[]; assets: Row[]; maintenance: Row[]; custody: Row[]; visitors: Row[]; passes: Row[]; infirmary: Row[] };
  knowledge: Array<{ doc: Row; chunks: Row[] }>;
  brandConfig: Record<string, unknown>;
}

const sid = (key: string) => I("student", key);
const secId = (key: string) => I("section", key);
const staffId = (i: number) => I("staff", i);

export function buildDemoPlan(now: Date, createdBy: string): DemoPlan {
  const today = istDate(now);
  const leaveDate = leaveClusterDate(today);
  const ses = I("session", DEMO_SESSION);
  const at = (ymd: string, hhmm: string) => `${ymd}T${hhmm}:00+05:30`;

  const classes = CLASSES.map((c) => ({ id: I("class", c.key), name: c.name, code: c.code }));
  const sections = SECTIONS.map((s) => ({ id: secId(s.key), class_id: I("class", s.cls), name: s.name }));
  const subjects = SUBJECTS.map((s) => ({ id: I("subject", s.key), name: s.name, code: s.code }));
  const classSubjects = CLASSES.flatMap((c) => SUBJECTS.slice(0, 5).map((s) => ({ id: I("cs", c.key, s.key), academic_session_id: ses, class_id: I("class", c.key), subject_id: I("subject", s.key) })));

  const staff = STAFF.map((name, i) => ({ id: staffId(i), employee_code: `NPA-T${String(i + 1).padStart(2, "0")}`, full_name: name, staff_category: "teaching", status: "active", designation: i === 0 ? "PGT Mathematics" : "TGT", department: "Academics", joining_date: "2019-04-01" }));
  const teacherAssignments = [
    { id: I("ta", "t1", "8A"), academic_session_id: ses, staff_id: staffId(0), section_id: secId("8A"), subject_id: null, is_class_teacher: true },
    { id: I("ta", "t1", "9A"), academic_session_id: ses, staff_id: staffId(0), section_id: secId("9A"), subject_id: I("subject", "MAT"), is_class_teacher: false },
    { id: I("ta", "t2", "5B"), academic_session_id: ses, staff_id: staffId(1), section_id: secId("5B"), subject_id: null, is_class_teacher: true },
  ];

  const students = STUDENTS.map((s, i) => ({ id: sid(s.key), admission_no: `NPA/${String(2200 + i)}`, full_name: s.name, class_label: CLASSES.find((c) => c.key === SECTIONS.find((x) => x.key === s.sec)!.cls)!.name, gender: s.gender, status: "active" }));
  const guardianNames = [...new Set(STUDENTS.map((s) => s.guardian))];
  const guardians = guardianNames.map((n, i) => ({ id: I("guardian", n), full_name: n, phone: `+9198390${String(10000 + i * 137).slice(0, 5)}` }));
  const studentGuardians = STUDENTS.map((s) => ({ id: I("sg", s.key), student_id: sid(s.key), guardian_id: I("guardian", s.guardian), relationship: "father", is_primary: true }));
  const enrollments = STUDENTS.map((s, i) => ({ id: I("enr", s.key), student_id: sid(s.key), academic_session_id: ses, class_id: I("class", SECTIONS.find((x) => x.key === s.sec)!.cls), section_id: secId(s.sec), roll_no: (i % 8) + 1, enrollment_status: "enrolled" }));

  // timetable: Monday to Saturday, six periods, three sections; the staff pattern never puts one teacher in two rooms at once
  const slots: Row[] = [];
  SECTIONS.forEach((s, si) => { for (let d = 1; d <= 6; d++) for (let p = 1; p <= 6; p++) slots.push({ id: I("slot", s.key, d, p), academic_session_id: ses, section_id: secId(s.key), subject_id: I("subject", SUBJECTS[(p + d + si) % 5]!.key), staff_id: staffId((p + d + si * 3) % 10), day_of_week: d, period_no: p, is_active: true }); });

  // attendance for the last ten school days
  const days = lastSchoolDays(today, 10);
  const attendanceSessions: Row[] = [], attendanceRecords: Row[] = [];
  for (const s of SECTIONS) for (const d of days) {
    const sessionId = I("att", s.key, d);
    attendanceSessions.push({ id: sessionId, academic_session_id: ses, section_id: secId(s.key), attendance_date: d, mode: "daily", period_no: 0, status: "submitted" });
    for (const st of STUDENTS.filter((x) => x.sec === s.key)) {
      const h = hashNum(`${st.key}:${d}`);
      attendanceRecords.push({ id: I("attr", st.key, d), attendance_session_id: sessionId, student_id: sid(st.key), status: h % 17 === 0 ? "absent" : h % 11 === 0 ? "late" : "present", source: "manual" });
    }
  }

  const homework = [
    { key: "mat", subj: "MAT", title: "Algebra: linear equations worksheet", ins: "Solve questions 1 to 15 from the worksheet shared in class and show every step.", due: 2 },
    { key: "sci", subj: "SCI", title: "Cells and tissues: diagram practice", ins: "Draw and label the plant and animal cell in your notebook.", due: 3 },
    { key: "hin", subj: "HIN", title: "Hindi: patra lekhan", ins: "Write a formal letter to the principal asking for a library period each week.", due: 4 },
  ].map((h) => ({ id: I("hw", h.key), academic_session_id: ses, section_id: secId("8A"), subject_id: I("subject", h.subj), assigned_by_staff_id: staffId(0), title: h.title, instructions: h.ins, due_at: at(addDays(today, h.due), "17:00"), status: "published" }));

  const holiday = (key: string, title: string, startsOn: string, endsOn = startsOn) => ({ id: I("cal", key), academic_year_label: "2026-27", title, event_type: "holiday", starts_on: startsOn, ends_on: endsOn, is_school_closed: true, audience: "all" });
  const calendar = [
    holiday("h1", "Diwali Break", "2026-11-08", "2026-11-12"),
    holiday("h2", "Guru Nanak Jayanti", "2026-11-24"),
    holiday("h3", "Christmas Day", "2026-12-25"),
    holiday("h4", "Republic Day", "2027-01-26"),
  ];

  const ann = (key: string, title: string, body: string, roles: string[], status: string, back: number) => ({ id: I("ann", key), title, body, audience_roles: roles, status, category: "general", publish_at: new Date(now.getTime() - back * 3_600_000).toISOString(), created_by: createdBy });
  const announcements = [
    ann("admissions", "Admissions open for the next academic session", "Applications for Nursery to Class 9 are now open. Please use the online inquiry form on the school website or visit the admissions desk between 9 am and 1 pm.", ["public"], "published", 30),
    ann("winter", "Winter timings from 1 December", "From 1 December the school runs from 8:30 am to 2:30 pm. The school gates will open at 8:10 am.", ["all", "public"], "published", 48),
    ann("ptm", "Parent-teacher meeting and fee reminder", "The parent-teacher meeting for Classes 5 to 9 is on the first Saturday of next month. Term 2 fees are due on 10 October; please clear pending dues to avoid the late fee.", ["parent", "student"], "published", 72),
    ann("staff", "Staff meeting: substitution arrangements", "All teachers are requested to attend the staff meeting on Friday at 2:45 pm in the library. The agenda is substitution cover during the coming week.", ["teacher", "admin_staff"], "published", 24),
    ann("draft", "Draft: Annual Day programme", "Draft only: schedule for the annual day rehearsals. Not yet approved by the principal.", ["public"], "draft", 12),
  ];

  // exams: a published Unit Test 1 with report cards for Aarav and Diya, and an upcoming Unit Test 2
  const scaleId = I("scale");
  const gradingScale = { id: scaleId, name: "CBSE 8-point scale", is_default: true, bands_json: CBSE_8_POINT_SCALE };
  const ut1 = I("term", "ut1"), ut2 = I("term", "ut2");
  const terms = [
    { id: ut1, academic_session_id: ses, grading_scale_id: scaleId, name: "Unit Test 1", term_code: "UT1", weightage_pct: 20, starts_on: addDays(today, -60), ends_on: addDays(today, -52), status: "published", published_at: at(addDays(today, -40), "10:00"), created_by: createdBy },
    { id: ut2, academic_session_id: ses, grading_scale_id: scaleId, name: "Unit Test 2", term_code: "UT2", weightage_pct: 20, starts_on: addDays(today, 10), ends_on: addDays(today, 18), status: "scheduled", created_by: createdBy },
  ];
  const schedules: Row[] = [];
  CLASSES.forEach((c) => SUBJECTS.slice(0, 5).forEach((s, i) => {
    schedules.push({ id: I("es", "ut1", c.key, s.key), exam_term_id: ut1, class_id: I("class", c.key), subject_id: I("subject", s.key), exam_date: addDays(today, -60 + i), start_time: "09:00", duration_minutes: 90, max_theory_marks: 40, max_internal_marks: 10, pass_marks: 17, is_graded_only: false });
    schedules.push({ id: I("es", "ut2", c.key, s.key), exam_term_id: ut2, class_id: I("class", c.key), subject_id: I("subject", s.key), exam_date: addDays(today, 10 + i), start_time: "09:00", duration_minutes: 90, max_theory_marks: 40, max_internal_marks: 10, pass_marks: 17, is_graded_only: false });
  }));
  const marks: Row[] = [], reportCards: Row[] = [];
  for (const who of [{ key: "aarav", cls: "8", sec: "8A", base: 33 }, { key: "diya", cls: "5", sec: "5B", base: 36 }]) {
    const recs = SUBJECTS.slice(0, 5).map((s, i) => ({ sched: I("es", "ut1", who.cls, s.key), theory: Math.min(40, who.base + ((i * 3) % 6)), internal: 8 + (i % 3) }));
    recs.forEach((r) => marks.push({ id: I("mk", who.key, r.sched), exam_schedule_id: r.sched, section_id: secId(who.sec), student_id: sid(who.key), theory_marks: r.theory, internal_marks: r.internal, attendance_flag: "present", is_locked: true }));
    const result = computeStudentTermResult({ studentId: sid(who.key), marks: recs.map((r) => ({ student_id: sid(who.key), exam_schedule_id: r.sched, theory_marks: r.theory, internal_marks: r.internal, attendance_flag: "present" })),
      schedules: schedules.filter((x) => String(x.exam_term_id) === ut1 && x.class_id === I("class", who.cls)).map((x) => ({ id: String(x.id), subject_id: String(x.subject_id), max_theory_marks: 40, max_internal_marks: 10, pass_marks: 17, is_graded_only: false })), gradingBands: CBSE_8_POINT_SCALE });
    const snapshot = { student_id: sid(who.key), term_id: ut1, academic_session_id: ses, section_id: secId(who.sec), subjects: result.subjects, total_obtained: result.total_obtained, total_max: result.total_max, overall_pct: result.overall_pct, overall_grade: result.overall_grade, cgpa: result.cgpa, result_status: result.result_status, compartment_subjects: result.compartment_subjects };
    reportCards.push({ id: I("rc", who.key, "ut1"), academic_session_id: ses, exam_term_id: ut1, student_id: sid(who.key), section_id: secId(who.sec), verification_code: `NPA-UT1-${who.key.toUpperCase()}-${hashNum(who.key).toString(36).toUpperCase().slice(0, 4)}`, snapshot_json: snapshot, overall_pct: result.overall_pct, overall_grade: result.overall_grade, result_status: result.result_status, payload_sha256: computeReportCardHash(snapshot), status: "published", published_by: createdBy, published_at: at(addDays(today, -40), "10:00") });
  }

  // fees: integer paise. Term 1 mostly paid; Term 2 open, with some already overdue
  const feeFor = (cls: string) => ({ "5": 2_200_000, "8": 2_600_000, "9": 2_900_000 })[cls]!;
  const structures = CLASSES.map((c) => ({ id: I("fs", c.key), name: `Annual fee 2026-27 - ${c.name}`, academic_year: DEMO_SESSION, class_label: c.name, components: [{ name: "Tuition", amount_paise: Math.round(feeFor(c.key) * 0.7) }, { name: "Development", amount_paise: Math.round(feeFor(c.key) * 0.2) }, { name: "Activities", amount_paise: feeFor(c.key) - Math.round(feeFor(c.key) * 0.7) - Math.round(feeFor(c.key) * 0.2) }], total_paise: feeFor(c.key), late_fee_rule: { type: "flat", amount_paise: 50_000 }, reminder_offsets: [-3, 0, 3] }));
  const invoices: Row[] = [], payments: Row[] = [], allocations: Row[] = [];
  STUDENTS.forEach((s, i) => {
    const cls = SECTIONS.find((x) => x.key === s.sec)!.cls, term = feeFor(cls) / 2;
    const t1Paid = i % 5 !== 3;                       // one in five has not paid term 1
    const t2: "open" | "partial" = s.key === "diya" ? "partial" : "open";
    const inv1 = I("inv", s.key, "t1"), inv2 = I("inv", s.key, "t2");
    invoices.push({ id: inv1, student_id: sid(s.key), fee_structure_id: I("fs", cls), invoice_no: `NPA/26-27/T1/${String(i + 1).padStart(3, "0")}`, period_label: "Term 1 (Apr-Sep)", due_date: addDays(today, -150), gross_paise: term, paid_paise: t1Paid ? term : 0, status: t1Paid ? "paid" : "open" });
    invoices.push({ id: inv2, student_id: sid(s.key), fee_structure_id: I("fs", cls), invoice_no: `NPA/26-27/T2/${String(i + 1).padStart(3, "0")}`, period_label: "Term 2 (Oct-Mar)", due_date: addDays(today, i % 2 ? -12 : 20), gross_paise: term, paid_paise: t2 === "partial" ? 1_000_000 : 0, status: t2 });
    const pay = (key: string, inv: string, amount: number, off: number, method: string) => {
      const pid = I("pay", s.key, key);
      payments.push({ id: pid, student_id: sid(s.key), amount_paise: amount, allocated_paise: amount, unallocated_paise: 0, method, provider: method === "upi_qr" ? "upi" : null, provider_txn_id: `DEMO${hashNum(pid).toString(36).toUpperCase().slice(0, 8)}`, idempotency_key: `nalanda-demo-pay-${pid}`, status: "succeeded", received_at: at(addDays(today, off), "11:15") });
      allocations.push({ id: I("alloc", s.key, key), payment_id: pid, invoice_id: inv, amount_paise: amount });
    };
    if (t1Paid) pay("t1", inv1, term, -140 + (i % 9), ["upi_qr", "cash", "bank_transfer"][i % 3]!);
    if (t2 === "partial") pay("t2a", inv2, 1_000_000, -5, "upi_qr");
  });

  // campus operations, shaped so each 038 scanner has something real to say
  const leaveStaff = [1, 2, 3];                          // approved on the same school day
  const leaves: Row[] = [
    ...leaveStaff.map((i) => ({ id: I("leave", i, "approved"), academic_session_id: ses, staff_id: staffId(i), leave_type: "cl", starts_on: leaveDate, ends_on: leaveDate, total_days: 1, reason: "Personal work", status: "approved", reviewed_by: createdBy, reviewed_at: addDays(today, -1) + "T09:00:00+05:30" })),
    ...[4, 5, 6, 7, 8].map((i) => ({ id: I("leave", i, "pending"), academic_session_id: ses, staff_id: staffId(i), leave_type: "cl", starts_on: addDays(leaveDate, 1), ends_on: addDays(leaveDate, 1), total_days: 1, reason: "Family function", status: "pending" })),
    { id: I("leave", 9, "rejected"), academic_session_id: ses, staff_id: staffId(9), leave_type: "sl", starts_on: addDays(leaveDate, -1), ends_on: addDays(leaveDate, -1), total_days: 1, reason: "Not specified", status: "rejected", reviewed_by: createdBy, reviewed_at: addDays(today, -1) + "T09:00:00+05:30" },
  ];
  const dow = isoWeekday(leaveDate);
  const coveredSlot = slots.find((s) => s.staff_id === staffId(1) && s.day_of_week === dow);
  const substitutions = coveredSlot ? [{ id: I("sub", "one"), timetable_slot_id: coveredSlot.id, substitution_date: leaveDate, absent_staff_id: staffId(1), substitute_staff_id: staffId(9), status: "assigned", assigned_by: createdBy }] : [];

  const item = (key: string, name: string, cat: string, unit: string, qty: number, reorder: number) => ({ id: I("item", key), item_code: `NPA-${key.toUpperCase()}`, name, category: cat, unit, current_qty: qty, reorder_level: reorder, is_active: true });
  const items = [item("chalk", "White chalk", "stationery", "box", 4, 10), item("marker", "Whiteboard markers", "stationery", "pcs", 6, 20), item("copy", "Notebooks (180 pages)", "stationery", "pcs", 240, 60), item("ream", "A4 paper", "stationery", "ream", 38, 15), item("sanitiser", "Hand sanitiser", "cleaning", "liter", 22, 8), item("shuttle", "Badminton shuttlecocks", "sports", "pack", 14, 5)];
  const transactions = items.filter((x) => Number(x.current_qty) > Number(x.reorder_level)).flatMap((x, i) => [3, 2, 1].map((k) => ({ id: I("txn", x.item_code, k), item_id: x.id, txn_type: "issue", quantity: 5 + i, qty_before: Number(x.current_qty) + 20, qty_after: Number(x.current_qty) + 15, recorded_by: createdBy, created_at: at(addDays(today, -k * 7), "12:00") })));

  const books = [["Wings of Fire", "A. P. J. Abdul Kalam", "non_fiction"], ["Panchtantra Tales", "Vishnu Sharma", "fiction"], ["NCERT Science Class 8", "NCERT", "textbook"], ["Atlas of India", "Survey of India", "reference"], ["Discovery of India", "Jawaharlal Nehru", "non_fiction"]]
    .map(([title, author, category], i) => ({ id: I("book", i), title, author, category, total_copies: 4, available_copies: 2, accession_prefix: `NPA-L${i}` }));
  const loan = (key: string, book: number, who: string, issuedBack: number, dueBack: number, returned = false) => ({ id: I("loan", key), book_id: I("book", book), borrower_type: "student", student_id: sid(who), accession_no: `NPA-L${book}-${key}`, issued_on: addDays(today, -issuedBack), due_on: addDays(today, -dueBack), returned_on: returned ? addDays(today, -dueBack + 1) : null, status: returned ? "returned" : "issued", issued_by: createdBy });
  const loans = [loan("1", 0, "ananya", 55, 41), loan("2", 2, "vihaan", 40, 26), loan("3", 1, "priya", 6, -8), loan("4", 3, "kabir", 3, -11), loan("5", 4, "ishita", 30, 16, true)];

  const asset = (key: string, name: string, cat: string, loc: string, extra: Row = {}) => ({ id: I("asset", key), asset_tag: `NPA-${key.toUpperCase()}`, name, category: cat, location_label: loc, status: "active", condition: "good", ...extra });
  const assets = [asset("proj1", "Classroom projector (8-A)", "av_smartboard", "Room 8-A", { amc_expires_on: addDays(today, 18) }), asset("lab1", "Computer lab desktops (20)", "it_hardware", "Computer lab"), asset("gen1", "Diesel generator 25 kVA", "electrical", "Utility block", { condition: "fair" }), asset("tbl1", "Science lab tables", "lab_equipment", "Science lab"), asset("sb1", "Smartboard (9-A)", "av_smartboard", "Room 9-A")];
  const maintenance = [{ id: I("maint", "gen1"), asset_id: I("asset", "gen1"), maintenance_type: "repair", reported_on: addDays(today, -45), status: "open", notes: "Starter motor needs replacement", logged_by: createdBy, created_at: at(addDays(today, -45), "10:00") }];
  const custody = [{ id: I("cust", "lab1"), asset_id: I("asset", "lab1"), to_location: "Computer lab", to_staff_id: staffId(4), transferred_by: createdBy, acknowledged_at: at(addDays(today, -60), "10:00"), created_at: at(addDays(today, -60), "09:00") }];

  const visitors = [
    { id: I("visitor", "left"), pass_no: "V-DEMO-001", visitor_name: "Suresh Awasthi", phone: "9415000001", visitor_type: "vendor", id_proof_type: "school_id", purpose: "Stationery delivery", status: "checked_in", checked_in_at: at(addDays(today, -1), "15:40"), logged_by: createdBy },
    { id: I("visitor", "ok"), pass_no: "V-DEMO-002", visitor_name: "Meera Kapoor", phone: "9415000002", visitor_type: "parent", id_proof_type: "school_id", purpose: "Meet class teacher", status: "checked_out", checked_in_at: at(addDays(today, -2), "10:10"), checked_out_at: at(addDays(today, -2), "10:50"), logged_by: createdBy },
  ];
  const passes = [0, 1, 2, 3].map((k) => ({ id: I("pass", k), pass_no: `GP-DEMO-${k + 1}`, student_id: sid(["priya", "kabir", "ananya", "arjun"][k]!), guardian_id: I("guardian", STUDENTS.find((x) => x.key === (["priya", "kabir", "ananya", "arjun"][k]!))!.guardian), verified_basis: "guardian_link", pickup_person_name: "Guardian (as registered)", pickup_person_phone: "9415000003", relationship: "parent", reason: "Doctor appointment", verification_method: "guardian_in_person", status: "exited", approved_by: createdBy, approved_at: at(addDays(today, -(k + 1)), "11:00"), exited_at: at(addDays(today, -(k + 1)), "13:15"), created_by: createdBy }));

  const visitStudents = ["kabir", "ishita", "mohd", "ananya", "vihaan", "priya"];
  const infirmary = [
    ...visitStudents.map((k, i) => ({ id: I("inf", k), academic_session_id: ses, student_id: sid(k), visited_at: at(addDays(today, -(i % 5) - 1), "10:30"), chief_complaint: "Routine check", outcome: "returned_to_class", recorded_by: createdBy })),
    { id: I("inf", "earlier"), academic_session_id: ses, student_id: sid("devansh"), visited_at: at(addDays(today, -10), "11:00"), chief_complaint: "Routine check", outcome: "returned_to_class", recorded_by: createdBy },
  ];

  const knowledge = KNOWLEDGE.map((k) => {
    const docId = I("kdoc", k.key);
    return {
      doc: { id: docId, title: k.title, category: k.category, audience: k.audience, raw_content: k.text, content_sha256: createHash("sha256").update(k.text).digest("hex"), status: "active", created_by: createdBy },
      chunks: chunkDocumentText(k.text).map((c) => ({ id: I("kchunk", k.key, c.chunk_index), doc_id: docId, chunk_index: c.chunk_index, audience: k.audience, content: c.content, token_estimate: Math.max(c.token_estimate, 1) })),
    };
  });

  const brandConfig = {
    demo: true,
    contact: { address: "Plot 14, Sector C, Gomti Nagar Extension, Lucknow, Uttar Pradesh 226010", phone: "0522-4001234", email: "office@nalanda-demo.dronaiq.in" },
    public_site: {
      tagline: "Curious minds. Confident futures.", description: "A co-educational CBSE school in Lucknow, Nursery to Class 9, built around strong foundations in language, mathematics and science.",
      affiliationNo: "2132999 (demo)", schoolCode: "60999", gradesOffered: "Nursery to Class 9", admissionsOfficeHours: "Mon to Fri, 9 am to 1 pm",
      academics: { heading: "Academics", summary: "A balanced CBSE programme with regular assessment, reading time and a hands-on science lab.", gradeBands: ["Foundation (Nursery to Class 2)", "Primary (Classes 3 to 5)", "Middle (Classes 6 to 8)", "Secondary (Class 9)"],
        pillars: [{ title: "Strong foundations", description: "Daily reading, number sense and writing practice in the early years." }, { title: "Learning by doing", description: "Weekly lab sessions and project work from Class 6.", badge: "Hands-on" }, { title: "Language fluency", description: "English and Hindi, with Sanskrit and Urdu as options." }] },
      facilities: { heading: "Campus", summary: "A safe, green campus close to Gomti Nagar.", items: [{ name: "Science and computer labs", description: "Well-equipped labs with trained instructors." }, { name: "Library", description: "A quiet reading room for research and independent study." }, { name: "Playground", description: "Space for football, cricket and badminton." }] },
      activities: { heading: "Beyond the classroom", items: [{ title: "Inter-house sports week", category: "Sports" }, { title: "Science exhibition", category: "STEM" }, { title: "Annual cultural evening", category: "Arts" }] },
      leadership: { quote: "We want every child to leave school curious, kind and ready for the world.", leaderName: "Dr. Meenakshi Verma", designation: "Principal", messageTitle: "From the Principal's desk" },
    },
  };

  return {
    today, leaveDate, ids: { tenantSlug: DEMO_SLUG, session: ses, fy: I("fy", DEMO_SESSION) },
    academics: { sessions: [{ id: ses, name: DEMO_SESSION, starts_on: "2026-04-01", ends_on: "2027-03-31", is_active: true, status: "active" }], classes, sections, subjects, classSubjects },
    people: { staff, teacherAssignments, students, guardians, studentGuardians, enrollments },
    school: { slots, attendanceSessions, attendanceRecords, homework, calendar, announcements },
    exams: { gradingScale, terms, schedules, marks, reportCards },
    fees: { structures, invoices, payments, allocations },
    ops: { leaves, substitutions, items, transactions, books, loans, assets, maintenance, custody, visitors, passes, infirmary },
    knowledge, brandConfig,
  };
}

/** The demo school shows everything: the Scholar Pro bundle (see lib/plans/catalog.ts). */
export const DEMO_PLUGINS = ["website_core", "admission_crm", "fee_recovery", "parent_ai", "principal_pulse", "cbse_disclosure", "dpdp_vault", "school_erp", "whatsapp_hub", "ops_intelligence", "transport_compliance", "ai_suite", "academic_intelligence", "finance_intelligence", "tally_connector", "attendance_adms", "aira_assistant"] as const;
export const STUDENT_KEYS = { aarav: sid("aarav"), diya: sid("diya") };
export const TEACHER_STAFF_ID = staffId(0);
export const GUARDIAN_OF_PARENT_USER = I("guardian", "Rakesh Sharma");
