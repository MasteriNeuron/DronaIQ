/**
 * Single typed content registry for the public marketing site: platform modules,
 * solutions, integrations, websites, resources, and company pages.
 */

export type Status = "available" | "addon" | "in_development" | "planned";

export const STATUS_LABEL: Record<Status, string> = {
  available: "Available",
  addon: "Optional add-on",
  in_development: "In development",
  planned: "Planned",
};

export const THEME_COUNT = 5;
export const TRIAL_DAYS = 14;

export type CategoryId =
  | "student-academics"
  | "finance-admin"
  | "campus-resources"
  | "intelligence-governance";

export interface Category {
  id: CategoryId;
  name: string;
  icon: string;
  blurb: string;
}

export const CATEGORIES: Category[] = [
  {
    id: "student-academics",
    name: "Student, Portals & Academics",
    icon: "GraduationCap",
    blurb: "Admissions to one-click enrolment, role workspaces, attendance, timetable, exams, and printable report cards.",
  },
  {
    id: "finance-admin",
    name: "Finance, Accounting & HR",
    icon: "Wallet",
    blurb: "UPI & online fee collection, double-entry accounting, budgets, vendor procurement, HR, and payroll.",
  },
  {
    id: "campus-resources",
    name: "Campus Operations & Student Life",
    icon: "Building2",
    blurb: "Gate passes, store inventory, campus assets, library circulation, student infirmary/welfare, houses, and transport compliance.",
  },
  {
    id: "intelligence-governance",
    name: "AI, Campus Intelligence & Governance",
    icon: "ShieldCheck",
    blurb: "Grounded School AI Assistant, morning briefs, plain-language school questions, 7-area health checks, CBSE disclosure, and DPDP consent safeguards.",
  },
];

export interface Faq {
  q: string;
  a: string;
}

export interface ModuleItem {
  slug: string;
  name: string;
  category: CategoryId;
  status: Status;
  icon: string;
  tagline: string;
  problem: string;
  how: string;
  caps: [string, string][];
  workflow: string[];
  roles: string[];
  access: string;
  faq: Faq;
  related: string[];
  sample: [string, string][];
}

const M = (
  slug: string,
  name: string,
  category: CategoryId,
  status: Status,
  icon: string,
  tagline: string,
  problem: string,
  how: string,
  caps: [string, string][],
  workflow: string[],
  roles: string[],
  access: string,
  faq: Faq,
  related: string[],
  sample: [string, string][],
): ModuleItem => ({
  slug,
  name,
  category,
  status,
  icon,
  tagline,
  problem,
  how,
  caps,
  workflow,
  roles,
  access,
  faq,
  related,
  sample,
});

export const MODULES: ModuleItem[] = [
  // ---- Student, Portals & Academics ----
  M(
    "admission-management",
    "Admissions & One-Click Enrolment",
    "student-academics",
    "available",
    "UserPlus",
    "Website enquiries, admission applications, document review, and one-click student enrolment.",
    "Enquiries arrive across phone calls, walk-ins, and the school website, while admitted children have to be re-typed manually into student registers, parent records, and class rolls.",
    "Brings website enquiries (including DronaIQ Aurora school microsite inquiries) together with an end-to-end admissions desk. Office staff review applications, verify documents, assign class and section placement, link parents, and enrol students in one step.",
    [
      ["Website Enquiry Capture", "Prospective parent enquiries from your school site land directly in the admissions board with WhatsApp follow-up links."],
      ["Formal Application Review", "Track shortlisted applications, campus visits, document verification, and complete decision notes."],
      ["One-Click Student Enrolment", "Move approved applicants straight into the active academic session, assigned section, and family directory."],
      ["Immediate Fee & Portal Readiness", "Connects newly enrolled students smoothly to fee schedules and parent portal access."],
    ],
    [
      "A parent submits an online enquiry on the school website or visits the front office.",
      "Authorised admissions staff review eligibility and verify submitted documents.",
      "Office staff confirm admission with one click and assign the child's class and section.",
      "Student profile, parent links, and portal access become ready automatically without re-typing.",
    ],
    ["Principal", "School administrators", "Front office team"],
    "Only authorised admissions staff and school leadership can view applications or enrol students, with strict per-school data isolation so no school can ever see another school's records.",
    {
      q: "Does confirming admission automatically create student and parent records?",
      a: "Yes. Confirming enrolment creates the child's student profile, class placement, and verified parent links in one step without manual re-entry.",
    },
    ["student-management", "role-portals", "fee-management"],
    [
      ["14", "New enquiries"],
      ["8", "Under review"],
      ["1-Click", "Enrolment"],
    ],
  ),
  M(
    "role-portals",
    "Four Dedicated Role Workspaces",
    "student-academics",
    "available",
    "Users",
    "Tailored daily portals for Principals, Teachers, Students, and Parents — all connected.",
    "Legacy software forces everyone into the same cluttered office screens. Principals need whole-school oversight, teachers need fast classroom workflows, students need daily clarity, and parents want clear answers on attendance, fees, and notices.",
    "DronaIQ provides four dedicated portals—for Principals, Teachers, Students, and Parents—with clear workspace navigation and a built-in bilingual School AI Companion.",
    [
      ["Principal Command Workspace", "School-wide health overview, early-warning alerts, morning briefs, and institutional knowledge management."],
      ["Teacher Workspace", "Today's timetable, assigned sections, quick roll-call, homework tracking, and parent communication."],
      ["Student Learning Workspace", "Daily class schedule, homework tasks, exam marks, report card progress, and school notices."],
      ["Parent Portal & ClearPay Fees", "Sibling switcher, monthly attendance, published report cards, school circulars, and transparent fee breakdown."],
    ],
    [
      "Every member signs in with a school-verified login.",
      "Each person opens the workspace matched to their school role.",
      "Principals see school leadership metrics, teachers see their assigned classes, students see their own progress, and parents see only their linked children.",
      "All updates refresh together in Indian Standard Time across web and mobile screens.",
    ],
    ["Principal", "Teacher", "Student", "Parent", "School administrators"],
    "Each login only sees what belongs to their role and verified family or class assignment, protected by strict per-school data isolation.",
    {
      q: "Can parents with more than one child switch between siblings from one account?",
      a: "Yes. Parents with multiple enrolled children can switch cleanly between their children for attendance, report cards, notices, and ClearPay fee breakdowns.",
    },
    ["admission-management", "school-ai-companion", "homework-and-academic-intel"],
    [
      ["4", "Role portals"],
      ["Multi-child", "Parent view"],
      ["Role-safe", "Family linked"],
    ],
  ),
  M(
    "student-management",
    "Student Records & Family Directory",
    "student-academics",
    "available",
    "Users",
    "One verified student and guardian profile shared across the entire school, with spreadsheet onboarding.",
    "Student details split across admission files, attendance registers, library cards, and fee sheets, while entering hundreds of existing records by hand takes weeks.",
    "Maintains one unified student and family directory shared across admissions, attendance, homework, exams, certificates, infirmary care, and fee receipts—plus validated spreadsheet import when onboarding.",
    [
      ["Unified Student Profile", "Identity, admission number, active class enrolment, roll number, and academic history in one place."],
      ["Family & Sibling Links", "Connects mothers, fathers, guardians, and siblings accurately across notices and fee receipts."],
      ["Guided Spreadsheet Import", "Bring student and staff lists from existing school sheets cleanly without duplicate profiles."],
      ["Parental Privacy Safeguards", "Tracks guardian consents and keeps audited change history for every update."],
    ],
    [
      "Students enter through one-click admission or guided spreadsheet onboarding.",
      "Parents and guardians connect cleanly to one or more children in the school.",
      "Attendance, exams, fees, library, and certificates all read the same verified profile.",
      "Office updates record an institutional audit entry automatically.",
    ],
    ["School administrators", "Front office team", "Teacher"],
    "Authorised office staff manage school records, teachers view their assigned students, parents view only their children, and students view only their own profile.",
    {
      q: "Can we import our existing student register without re-typing everything?",
      a: "Yes. Our guided spreadsheet onboarding validates columns and imports student, class, and family records cleanly.",
    },
    ["admission-management", "attendance-management", "role-portals"],
    [
      ["Family", "Linked parents"],
      ["Sheet", "Easy import"],
      ["Private", "School isolated"],
    ],
  ),
  M(
    "attendance-management",
    "Student & Staff Attendance",
    "student-academics",
    "available",
    "CalendarCheck",
    "Fast daily class roll-call, staff attendance tracking, and optional biometric terminal support.",
    "Paper attendance registers delay parent follow-up, and schools struggle to see attendance dips across sections before absenteeism grows.",
    "Teachers submit daily roll-call right inside their Teacher Workspace, office staff track faculty attendance, parents view monthly summaries in the Parent Portal, and compatible eSSL / ZKTeco terminals can sync punch timings directly.",
    [
      ["Fast Section Roll-Call", "Record present, absent, late, half-day, and excused statuses in seconds."],
      ["Parent & Student Visibility", "Families inspect monthly attendance percentages and daily logs in Indian Standard Time."],
      ["Staff Presence Tracking", "Monitor faculty attendance and spot uncovered teaching periods automatically."],
      ["Optional Biometric Terminal Sync", "Compatible eSSL and ZKTeco attendance machines push timings directly over school Wi-Fi or 4G without storing fingerprint images."],
    ],
    [
      "The class teacher opens their assigned section and submits daily roll-call.",
      "Monthly and term-to-date attendance percentages update automatically.",
      "Sections with low attendance appear early for principals and class coordinators.",
      "Approved staff leave syncs directly to timetable substitute planning.",
    ],
    ["Teacher", "Principal", "School administrators", "Parent"],
    "Teachers only mark their assigned classes; parents only see attendance for their own children; students see only their personal record.",
    {
      q: "Can teachers mark attendance straight from the Teacher Workspace?",
      a: "Yes. Teachers mark daily section roll-call directly in their workspace, and parents see updated monthly attendance immediately.",
    },
    ["timetable-management", "role-portals", "biometric"],
    [
      ["IST", "Daily roll-call"],
      ["Early", "Dip alerts"],
      ["Sync", "eSSL / ZKTeco"],
    ],
  ),
  M(
    "academic-management",
    "Classes, Sessions & Promotion",
    "student-academics",
    "available",
    "BookOpen",
    "Manage academic years, classes, sections, subjects, and reviewed year-end student promotions.",
    "Every new academic session requires setting up sections, subjects, and teacher allocations—and moving an entire batch up a grade without risking lost history.",
    "Organises academic years, class/section structures, teacher subject assignments, and preview-before-commit batch promotion across sessions.",
    [
      ["Session & Term Setup", "Configure active academic years, terms, and school working calendars centrally."],
      ["Canonical Class & Subject Structure", "Maintain clean grade and subject lists shared across timetable, homework, and exams."],
      ["Faculty Subject Allocation", "Assign class teachers and subject teachers clearly per section."],
      ["Preview-First Batch Promotion", "Preview promotion eligibility across an entire grade before confirming rollover to the next year."],
    ],
    [
      "Configure the active academic session, classes, sections, and subjects.",
      "Assign subject teachers and class teachers to each section.",
      "At session close, preview promotion outcomes across exam results.",
      "Confirm year-end promotion cleanly while preserving historical records.",
    ],
    ["School administrators", "Principal"],
    "Authorised academic coordinators and principals control class setups and batch promotions.",
    {
      q: "Can we review the promotion list before moving students into the next academic year?",
      a: "Yes. DronaIQ lets leadership preview every class promotion batch and check eligibility before confirming the new session.",
    },
    ["student-management", "timetable-management", "assessment-management"],
    [
      ["Active", "Sessions"],
      ["Preview", "Batch promote"],
      ["Audited", "Year rollover"],
    ],
  ),
  M(
    "timetable-management",
    "Timetable & Substitute Cover",
    "student-academics",
    "available",
    "CalendarClock",
    "Bell schedules, section timetables, teacher workload balance, and quick substitute planning.",
    "Coordinating weekly periods and finding available substitute teachers during morning assembly takes phone calls and handwritten registers.",
    "Manages school bell timings, weekly section slots, teacher period load, and smart substitute suggestions whenever approved staff leave overlaps scheduled classes.",
    [
      ["Bell Timings & Class Slots", "Set period durations and weekday schedules per class and section."],
      ["Faculty Workload Clarity", "Review each teacher's weekly period load before assigning extra classes."],
      ["Substitute Suggestions", "Identify qualified free teachers immediately when staff take leave."],
      ["Live Daily View", "Teachers and students see their exact period schedule for today inside their workspaces."],
    ],
    [
      "Configure bell timings and assign weekly periods for every section.",
      "Teachers and students see today's schedule directly in their daily portals.",
      "When approved leave overlaps a period, generate qualified substitute cover options.",
      "School health checks flag any uncovered class periods early each morning.",
    ],
    ["School administrators", "Principal", "Teacher", "Student"],
    "Teachers and students view their schedules cleanly; timetable changes and substitute assignments are restricted to authorised coordinators and principals.",
    {
      q: "Does the timetable help when a teacher applies for leave?",
      a: "Yes. Approved leave automatically highlights uncovered periods and recommends available teachers so classes never stay unattended.",
    },
    ["attendance-management", "homework-and-academic-intel", "ops-intelligence"],
    [
      ["Slots", "Bell schedules"],
      ["Cover", "Substitutes"],
      ["Load", "Balanced view"],
    ],
  ),
  M(
    "homework-and-academic-intel",
    "Homework & Academic Progress",
    "student-academics",
    "available",
    "Brain",
    "Daily homework assignments, submission tracking, curriculum topics, and learning-gap support.",
    "Homework gets lost inside informal chat groups, and topic-level learning gaps are often discovered too late in the term.",
    "Combines structured class homework and student submissions with curriculum competency tracking, teacher-approved grading assistance, and targeted learning-gap follow-ups.",
    [
      ["Structured Homework & Submissions", "Publish section homework with clear due dates and check submissions across Teacher, Student, and Parent portals."],
      ["Curriculum Competency Map", "Link lessons and assessments to school curriculum topics."],
      ["Educator-Approved Grading Support", "Assist teachers with draft feedback that always requires explicit teacher review and approval."],
      ["Learning-Gap Follow-Up", "Spot subjects or classes falling behind early and track supportive interventions."],
    ],
    [
      "Teachers assign homework or record classroom competency notes for their sections.",
      "Students view due dates and submit work cleanly from their portal (with bilingual title support).",
      "Class analytics highlight topics where learners need extra support.",
      "Teachers review and approve all grades and support plans before publishing.",
    ],
    ["Teacher", "Student", "Parent", "Principal"],
    "Students view and submit only their own work; parents inspect only their linked child's homework and progress; teachers approve all grades.",
    {
      q: "Are marks or feedback ever published without teacher review?",
      a: "Never. Every assisted suggestion or intervention requires explicit teacher review and confirmation before students or parents see it.",
    },
    ["assessment-management", "report-cards", "role-portals"],
    [
      ["Homework", "Due & submit"],
      ["Insights", "Learning gaps"],
      ["Reviewed", "Teacher sign-off"],
    ],
  ),
  M(
    "assessment-management",
    "Exams & Marks Entry",
    "student-academics",
    "available",
    "ClipboardCheck",
    "Exam terms, subject schedules, controlled teacher mark entry, and result sign-off.",
    "Collecting term marks in disconnected spreadsheets leads to formula mistakes, missing entries, and delayed report cards.",
    "Organises unit tests, mid-terms, and annual exams with role-scoped mark entry per subject teacher and structured principal sign-off before results go live.",
    [
      ["Exam Terms & Schedules", "Configure term papers, maximum marks, and assessment weightages centrally."],
      ["Subject-Scoped Mark Entry", "Teachers enter marks only for their assigned classes and subjects."],
      ["Completion & Sign-Off Controls", "See pending vs completed subjects clearly before publishing results."],
      ["Leadership Readiness Feed", "Exam completion and class trends flow straight into Principal Command."],
    ],
    [
      "Academic coordinator configures the exam term and subject papers.",
      "Subject teachers enter marks inside their Teacher Workspace.",
      "Principal or exam coordinator verifies completeness and publishes term results.",
      "Published marks populate student report cards and class summaries automatically.",
    ],
    ["Teacher", "School administrators", "Principal"],
    "Subject teachers only edit marks for their assigned classes; only authorised exam coordinators and principals can lock and publish results.",
    {
      q: "Do published exam marks flow straight into Student and Parent portals?",
      a: "Yes. Once leadership approves and publishes a term, verified marks and report cards become visible in the Student and Parent workspaces.",
    },
    ["report-cards", "homework-and-academic-intel", "academic-management"],
    [
      ["Terms", "Scheduled"],
      ["Scoped", "Teacher entry"],
      ["Gated", "Sign-off"],
    ],
  ),
  M(
    "report-cards",
    "Published Report Cards & A4 Printouts",
    "student-academics",
    "available",
    "FileText",
    "Digital progress cards in family portals paired with CBSE-ready A4 print layouts.",
    "Formatting report cards by hand wastes weeks every term and risks mismatched grades between printed sheets and parent portals.",
    "Pairs digital published term cards inside Student and Parent portals with an authentic A4 institutional print layout featuring school letterhead, scholastic marks, co-scholastic ratings, attendance, and signatory blocks.",
    [
      ["Indian K-12 A4 Print Design", "Clean letterhead, student profile, scholastic tables, co-scholastic grades, and Principal/Class Teacher signature blocks."],
      ["True Print & PDF Export", "Crisp A4 formatting ready for direct campus printing or PDF archiving."],
      ["Tamper-Evident Verification", "Each issued card carries an official snapshot and verification code."],
      ["Family Portal Access", "Parents and students view published report cards securely as soon as terms are released."],
    ],
    [
      "Term exam marks and attendance are finalised and approved.",
      "Report cards publish digitally with an official verification reference.",
      "Students and parents inspect grades safely inside their portals.",
      "School office prints crisp A4 copies whenever physical distribution is needed.",
    ],
    ["Teacher", "Principal", "Parent", "Student"],
    "Parents and students view only published report cards for their own verified profile or linked children.",
    {
      q: "Are print-ready A4 report cards available right away?",
      a: "Yes. Both digital report card publishing for families and print-ready A4 institutional report cards are built in.",
    },
    ["assessment-management", "certificate-management", "role-portals"],
    [
      ["A4", "Print ready"],
      ["Portals", "Family view"],
      ["Verified", "Code stamp"],
    ],
  ),
  M(
    "certificate-management",
    "Transfer Certificates & Verification",
    "student-academics",
    "available",
    "Award",
    "Approved Transfer and Bonafide certificates with official A4 printouts and instant verification.",
    "Typing Transfer Certificates by hand invites spelling or date mistakes and gives receiving schools no easy way to verify genuineness.",
    "Generates Transfer and Bonafide certificates directly from verified student records, routes them through Principal approval, prints clean A4 layouts, and provides a public verification code lookup.",
    [
      ["Principal Approval Workflow", "Office drafts from verified student records; the Principal approves issuance cleanly."],
      ["Official A4 Certificate Print", "Includes admission number, UDISE PEN, date of birth in words, conduct, book/serial number, and seals."],
      ["Instant Authenticity Check", "Receiving institutions can confirm a certificate's validity using its unique verification code."],
      ["Complete Issue Register", "Maintains an unalterable issue and approval log for inspections."],
    ],
    [
      "Office drafts a Transfer Certificate directly from the student's verified profile.",
      "Principal reviews and approves the certificate.",
      "Print the A4 certificate complete with serial number and verification code.",
      "Receiving schools confirm authenticity online with the verification code.",
    ],
    ["Front office team", "Principal", "School administrators"],
    "Only authorised office staff may prepare certificates and only the Principal or authorised head can approve final issuance.",
    {
      q: "Can another school verify if one of our Transfer Certificates is genuine?",
      a: "Yes. Every issued Transfer Certificate carries a unique verification code that can be checked publicly for authenticity.",
    },
    ["student-management", "report-cards", "cbse-disclosure"],
    [
      ["A4 TC", "Official layout"],
      ["Signed", "Principal gate"],
      ["Verified", "Code lookup"],
    ],
  ),

  // ---- Finance, Accounting & HR ----
  M(
    "fee-management",
    "Fee Collection, Online Payments & ClearPay",
    "finance-admin",
    "available",
    "Wallet",
    "UPI and card fee collection, automatic oldest-due-first settlement, ClearPay family clarity, and A4 fee receipts.",
    "Fee counters, confusing partial payments, manual refund approvals, and unclear instalment breakdowns frustrate both parents and accounts teams.",
    "Unifies Bharat UPI & gateway checkout, automatic oldest-due-first fee settlement, maker-checker refund controls, dual-copy A4 fee receipts, and the ClearPay parent fee workspace.",
    [
      ["UPI & Automatic Oldest-Due Settlement", "Accept full or partial fee payments with late-fee and concession rules applied accurately in exact paise."],
      ["Online Checkout & Approved Refunds", "Collect UPI, cards, and net banking online while requiring separate Principal or admin approval for any refund."],
      ["ClearPay Family Workspace", "Parents see child-by-child dues, concessions, fines, amount paid, and exact remaining balance clearly."],
      ["Dual-Copy A4 Fee Receipts", "Generate print-ready official receipts with rupee totals in both figures and words."],
    ],
    [
      "School creates fee schedules and term instalments per student.",
      "Parents review itemised child dues in ClearPay and pay via UPI, card, or office counter.",
      "Confirmed payments automatically settle oldest dues first and issue an official A4 receipt.",
      "Any refund request passes through separate approval before processing.",
    ],
    ["Accounts team", "Principal", "Parent"],
    "Payment records cannot be silently altered; parents can only view dues and initiate payments for their verified enrolled children.",
    {
      q: "How does DronaIQ handle partial payments and sibling concessions?",
      a: "Balances calculate accurately down to exact paise—accounting for concessions, late fees, and prior payments—and automatically apply partial receipts to the oldest pending dues first.",
    },
    ["accounting-and-procurement", "accounting", "payment-gateways"],
    [
      ["Exact", "Rupee & paise"],
      ["Auto", "Oldest-due first"],
      ["Dual Copy", "A4 Receipt"],
    ],
  ),
  M(
    "accounting-and-procurement",
    "Double-Entry Accounting, Budgets & Vendors",
    "finance-admin",
    "available",
    "Landmark",
    "Chart of accounts, balanced journals, bank reconciliation, departmental budgets, and vendor procurement.",
    "Schools often keep fee receipts in one tool, purchase approvals in paper folders, and wait weeks after year-end for accountants to match bank statements.",
    "Provides a complete school finance core covering chart of accounts, double-entry journals, bank statement matching, budget approvals, end-to-end vendor purchasing, and cash-flow planning.",
    [
      ["Balanced Journals & Trial Balance", "Maintain chart of accounts, post or reverse entries, close financial periods, and review school financial statements."],
      ["Bank & Gateway Matching", "Import bank statements, match settled fee receipts automatically, and resolve differences cleanly."],
      ["Departmental Budgets & Variance", "Set annual budgets per department, review commitments, and spot overspend early."],
      ["Vendor Purchasing Control", "Manage purchase requests, quotes, purchase orders, goods-received notes, three-way bill matching, and cash-flow projections."],
    ],
    [
      "Configure your school chart of accounts, financial year, and approved budgets.",
      "Daily fee receipts and approved vendor bills post clean, balanced accounting entries.",
      "Match bank statements and online settlements with minimal manual checking.",
      "Track departmental budgets, cash-flow outlook, and unusual spending alerts.",
    ],
    ["Accounts team", "Principal", "School administrators"],
    "Separate permissions ensure staff creating entries or bills cannot self-approve period closes or vendor payouts.",
    {
      q: "Does vendor purchasing check against approved school budgets?",
      a: "Yes. Purchase requests and vendor invoices connect directly to approved departmental budgets and goods-received checks.",
    },
    ["fee-management", "accounting", "reports-and-mis"],
    [
      ["Ledger", "Double-entry"],
      ["3-Way", "PO & bill match"],
      ["Outlook", "Budgets & cash"],
    ],
  ),
  M(
    "accounting",
    "TallyPrime Connector",
    "finance-admin",
    "addon",
    "FileSpreadsheet",
    "Optional connector posting verified DronaIQ fee receipts straight into TallyPrime as vouchers.",
    "Accounts teams using TallyPrime often spend hours re-typing daily fee receipts by hand between systems.",
    "Confirmed fee receipts queue automatically and post as balanced receipt vouchers into your school's TallyPrime company through a small Windows connector.",
    [
      ["Structured Receipt Vouchers", "Each verified fee receipt posts once cleanly without duplicate entries."],
      ["Ledger Head Mapping", "Match your school fee categories directly to your existing TallyPrime ledgers."],
      ["Reliable Delivery Queue", "Tracks pending, posted, and retry status with full visibility for accounts staff."],
      ["Per-School Connector Keys", "Dedicated credentials your school can revoke anytime."],
    ],
    [
      "A fee receipt is confirmed in DronaIQ.",
      "The voucher waits safely in your school's sync queue.",
      "The lightweight Windows connector posts the voucher into TallyPrime.",
      "Confirmation status updates right back inside your admin console.",
    ],
    ["Accounts team"],
    "Uses dedicated revocable school connector credentials; requires your school's own TallyPrime licence.",
    {
      q: "Can our school use DronaIQ's built-in accounting without TallyPrime?",
      a: "Yes. Full double-entry school accounting is included as standard; the TallyPrime connector is an optional add-on if your auditor prefers Tally.",
    },
    ["accounting-and-procurement", "fee-management", "tallyprime"],
    [
      ["Vouchers", "Auto-posted"],
      ["Mapped", "Tally ledgers"],
      ["Safe", "No duplicates"],
    ],
  ),
  M(
    "hr-and-payroll",
    "HR, Leave, Hiring & Payroll",
    "finance-admin",
    "available",
    "Briefcase",
    "Staff leave approvals, teacher hiring, monthly salary runs, bank transfer files, and A4 payslips.",
    "Schools often juggle paper leave slips, scattered hiring folders, and manual salary sheets without printable compliant payslips.",
    "Manages leave policies and balances, faculty recruitment through onboarding, salary structures, reviewed monthly payroll runs, bank transfer sheets, and printable A4 payslips.",
    [
      ["Leave Policies & Balances", "Staff apply digitally, check leave balances, and receive timely approvals."],
      ["Hiring to Staff Profile", "Track job openings, interview notes, and offer acceptance—converting new hires straight into staff profiles."],
      ["Monthly Payroll & Bank Transfer File", "Generate payroll runs, route through leadership review, lock the run, and download bank NEFT sheets."],
      ["Printable A4 Staff Payslips", "Teachers and staff download monthly payslips detailing earnings, PF, PT, TDS, and net pay in words."],
    ],
    [
      "Staff apply for leave; principals review and approve (updating timetable cover needs).",
      "Monthly payroll runs calculate earnings and deductions from active salary structures.",
      "Authorised leadership approves and locks the payroll before exporting bank transfer files.",
      "Staff view and download verified A4 payslips anytime.",
    ],
    ["School administrators", "Principal", "Accounts team", "Teacher"],
    "Staff see only their own leave and payslips; leave approvals and payroll management are restricted strictly to authorised HR, finance, and principal roles.",
    {
      q: "Does approved staff leave alert the coordinator about classes needing cover?",
      a: "Yes. Approved faculty leave links straight into substitute teacher planning and morning campus health alerts.",
    },
    ["timetable-management", "accounting-and-procurement", "reports-and-mis"],
    [
      ["Leave", "Balances & flow"],
      ["Payroll", "Bank transfer"],
      ["A4 Slip", "Print ready"],
    ],
  ),
  M(
    "reports-and-mis",
    "Reports, MIS & Executive Insights",
    "finance-admin",
    "available",
    "BarChart3",
    "Live school dashboards across attendance, fee collections, overdue ageing, admissions, and finances.",
    "Trustees and principals asking routine questions about fees or attendance often wait days for staff to assemble spreadsheets.",
    "Brings school-wide attendance, billed vs collected fees, receivables ageing, and admissions conversion together into live leadership views and plain-language English or Hindi Q&A.",
    [
      ["Attendance & Absenteeism Trends", "Inspect school-wide and class-wise attendance across custom Indian Standard Time date ranges."],
      ["Fee Collections & Overdue Ageing", "Monitor billed vs received amounts, pending ageing buckets, and cash-flow health."],
      ["Admissions Funnel Tracking", "Follow conversion rates from first website enquiry through enrolled admission."],
      ["Plain-Language Questions (EN / हिन्दी)", "Ask clear operational questions in English or Hindi and get sourced answers from live records."],
    ],
    [
      "Daily attendance, fees, and admissions update live metrics automatically.",
      "Leadership views clean summaries inside the Principal Command Workspace.",
      "Principals can ask plain English or Hindi questions about school figures.",
      "Daily Executive Briefs bring key shifts together for morning review.",
    ],
    ["Principal", "School administrators", "Accounts team"],
    "Restricted strictly to authorised leadership and accounts roles; summaries never expose private student details unnecessarily.",
    {
      q: "Are leadership reports connected to the morning Executive Brief?",
      a: "Yes. Morning Executive Briefs and plain-language questions read directly from your live verified school records.",
    },
    ["institutional-ai", "ops-intelligence", "fee-management"],
    [
      ["Live", "School reports"],
      ["Ageing", "Fee tracking"],
      ["EN / हि", "Plain questions"],
    ],
  ),

  // ---- Campus Operations & Student Life ----
  M(
    "gate-and-assets",
    "Gate Passes, Inventory & Campus Assets",
    "campus-resources",
    "available",
    "DoorOpen",
    "Visitor check-ins, guardian-approved student early exits, store stock, and equipment AMC tracking.",
    "Unverified gate slips, sudden stationery or uniform stock-outs, and forgotten equipment maintenance contracts create campus safety and audit gaps.",
    "Covers front-gate visitor check-in and check-out, parent-approved student early-exit passes, uniform and lab store inventory, and campus equipment custody and AMC expiry reminders.",
    [
      ["Visitor & Student Early-Exit Gate", "Log campus visitors clearly and verify guardian permission before any student exits early."],
      ["Store Stock & Reorder Alerts", "Track issues and returns, catch unusual stock usage spikes, and warn before items run out."],
      ["Equipment & AMC Reminders", "Track asset handovers, maintenance logs, disposals, and expiring service contracts."],
      ["Daily Campus Health Checks", "Automatic daily sweeps highlight after-hours visitors, low stock, and pending asset checks."],
    ],
    [
      "Gate security logs visitors or verifies guardian approval for student early exits.",
      "Store staff record stock disbursements and scheduled stock counts.",
      "Operations tracks equipment custody and upcoming maintenance renewals.",
      "Leadership sees exceptions—like overdue pickups or low uniforms—right away.",
    ],
    ["School administrators", "Principal", "Front office team"],
    "Separates gate desk entry, store stock management, and senior approval for disposals or stock write-offs.",
    {
      q: "Does gate management cover both outside visitors and student early pickups?",
      a: "Yes. Both visitor check-in logs and guardian-verified student early-exit passes are built in.",
    },
    ["ops-intelligence", "inventory-management", "health-management"],
    [
      ["Gate", "Visitors + Exits"],
      ["Stock", "Reorder alerts"],
      ["Assets", "AMC reminders"],
    ],
  ),
  M(
    "library-management",
    "Library Management",
    "campus-resources",
    "available",
    "Library",
    "Book catalogue, issue and return desk, reservations, overdue tracking, and approved fine waivers.",
    "Handwritten register cards slow down library periods and make following up on overdue books a chore.",
    "Manages your school book catalogue, individual copy issue/return, student reservations, overdue tracking, and approved fine waivers—feeding overdue alerts cleanly into daily campus checks.",
    [
      ["Book & Copy Catalogue", "Maintain searchable school titles, ISBNs, shelves, and available copy counts."],
      ["Fast Issue & Return Desk", "Issue books to students or staff, process returns, and waive fines with approval."],
      ["Reservations Queue", "Allow readers to reserve popular titles cleanly."],
      ["Overdue Monitoring", "Automatically flags overdue books beyond the school's grace period."],
    ],
    [
      "Maintain your book and copy catalogue.",
      "Issue copies or manage student book reservations.",
      "Record returns and apply approved fine waivers cleanly.",
      "Spot overdue circulation automatically in daily campus checks.",
    ],
    ["School administrators", "Teacher", "Principal"],
    "Authorised library staff manage book circulation; fine waivers require senior approval.",
    {
      q: "Are overdue library books surfaced to leadership automatically?",
      a: "Yes. Daily campus health checks watch overdue book loans against your school's configurable grace window.",
    },
    ["student-management", "activities-and-houses", "ops-intelligence"],
    [
      ["Loans", "Issue & return"],
      ["Holds", "Reservations"],
      ["Alerts", "Overdue watch"],
    ],
  ),
  M(
    "inventory-management",
    "Inventory & Store Operations",
    "campus-resources",
    "available",
    "Boxes",
    "Store item master, issue/return logs, reorder alerts, usage-spike checks, and physical stock audits.",
    "Lab consumables, stationery, and school uniforms run out unexpectedly when stock sits in unreviewed notebooks.",
    "Tracks store items, issue and return transactions, minimum reorder quantities, reviewed physical audits, and automated weekly usage-spike alerts.",
    [
      ["Reorder Level Alerts", "Warn staff automatically whenever items fall to minimum stock or run out."],
      ["Issue & Return Ledgers", "Track store disbursements across departments accurately."],
      ["Reviewed Stock Audits", "Run physical stock counts with senior verification before closing adjustments."],
      ["Unusual Usage Detection", "Spots sudden jumps in weekly consumption before waste or leakage grows."],
    ],
    [
      "Set store catalogue items and safe minimum quantities.",
      "Log daily stock issues and returns across campus departments.",
      "Complete periodic physical stock counts with approval.",
      "Receive automatic warnings when stock runs low or usage spikes.",
    ],
    ["School administrators", "Accounts team", "Principal"],
    "Store edits are limited to authorised operations staff; audit write-offs require separate approval.",
    {
      q: "How does DronaIQ spot unusual store consumption?",
      a: "Automated checks compare each week's net store usage against normal school history and flag unusual spikes for review.",
    },
    ["gate-and-assets", "accounting-and-procurement", "ops-intelligence"],
    [
      ["Low Stock", "Alerts active"],
      ["Spikes", "Usage watch"],
      ["Audits", "Approval flow"],
    ],
  ),
  M(
    "health-management",
    "Student Welfare, Infirmary & Scholarships",
    "campus-resources",
    "available",
    "HeartPulse",
    "Confidential infirmary logs, medical allergy notes, discipline reviews, and scholarship decisions.",
    "Student health visits, allergy records, pastoral discipline notes, and scholarship awards demand absolute privacy alongside fast access for authorised nurses and principals.",
    "Keeps confidential student health profiles, campus infirmary visit logs, discipline review workflows, and scholarship approvals—while campus-wide trend alerts protect every child's identity.",
    [
      ["Confidential Health Profiles", "Allergy, emergency, and health notes visible strictly to authorised school medical and leadership staff."],
      ["Infirmary Visit Log", "Record campus sick-bay visits accurately without exposing sensitive notes."],
      ["Discipline & Scholarship Reviews", "Structured workflow for fair principal review and recorded outcomes."],
      ["Privacy-Protected Health Trends", "Monitors class or school infirmary trends strictly in anonymous group counts—never naming individual children."],
    ],
    [
      "School nurse or authorised staff records infirmary visits cleanly.",
      "Discipline or scholarship cases route cleanly for Principal review.",
      "Campus intelligence checks group-level visit trends to catch seasonal illness early.",
      "Individual student medical details never appear in broad school alerts.",
    ],
    ["Principal", "School administrators"],
    "Medical records are strictly restricted to authorised medical and leadership staff; trend alerts enforce privacy thresholds so single students are never exposed.",
    {
      q: "Can school-wide alerts ever expose a child's medical details?",
      a: "Never. School health alerts monitor anonymous group counts only and enforce strict privacy thresholds before raising any trend.",
    },
    ["dpdp-consent-vault", "ops-intelligence", "activities-and-houses"],
    [
      ["Private", "Child protected"],
      ["Infirmary", "Visit log"],
      ["Fair", "Scholarships"],
    ],
  ),
  M(
    "activities-and-houses",
    "Houses, Clubs & Co-Curricular Life",
    "campus-resources",
    "available",
    "Trophy",
    "School houses, live point standings, student clubs, and sports or cultural event tracking.",
    "House points, club rosters, and co-curricular participation sit in temporary sheets that rarely connect back to student recognition.",
    "Organises school houses, member assignments, house points, live leaderboards, student clubs, and competition participation—shared cleanly with students in their portal.",
    [
      ["House Points & Leaderboards", "Configure school houses, assign students, award points, and display current standings."],
      ["Clubs & Societies", "Organise arts, robotics, debate, Eco, and sports clubs in one directory."],
      ["Event Participation Log", "Track student participation and recognitions across school events."],
      ["Student Portal Sync", "Learners view house standing and event recognitions directly inside their workspace."],
    ],
    [
      "Configure school houses and co-curricular clubs.",
      "Assign student members and log event participation.",
      "Award house points and keep standings transparent.",
      "Celebrate student engagement cleanly inside portals.",
    ],
    ["Teacher", "School administrators", "Student"],
    "Teachers and activity coordinators manage points and clubs; students view personal participation and house standings.",
    {
      q: "Can house masters award house points directly inside DronaIQ?",
      a: "Yes. Authorised teachers and coordinators can log house points and update standings right from their workspace.",
    },
    ["role-portals", "library-management", "student-management"],
    [
      ["Houses", "Leaderboards"],
      ["Clubs", "Roster"],
      ["Events", "Participation"],
    ],
  ),
  M(
    "transport-management",
    "Transport Compliance & Route Experience",
    "campus-resources",
    "addon",
    "Bus",
    "Vehicle compliance tracking and GPS connectivity health live today; live bus routes and boarding updates upcoming.",
    "Transport coordinators must monitor vehicle fitness, speed-governor compliance, and GPS health while preparing clear pickup and drop visibility for parents—without simulating live locations.",
    "Tracks contractor bus compliance documents, driver and attendant rosters, and daily vehicle connectivity and speed compliance health today. Live route stops and student boarding confirmation are designed and upcoming.",
    [
      ["Vehicle & Crew Document Alerts", "Track GPS compliance, 40 km/h speed governors, police verification, and medical fitness expiry dates."],
      ["GPS Connectivity & Speed Health", "Measures daily tracker connectivity health, camera status, and overspeed counts from existing vehicle hardware."],
      ["Privacy-First Edge Handling", "Processes compliance health summaries rather than storing raw student location trails."],
      ["Live Routes & Boarding (Upcoming)", "Morning pickup and afternoon drop route views with boarding events are designed and upcoming."],
    ],
    [
      "Register school buses, drivers, and attendants inside Transport Compliance.",
      "Existing vehicle trackers send connectivity and speed-compliance signals.",
      "Coordinators review daily tracker health and expiring vehicle documents.",
      "Live bus stop timelines and boarding updates will connect cleanly when released.",
    ],
    ["School administrators", "Principal", "Parent (Upcoming)"],
    "Vehicle compliance records and driver checks are restricted to authorised transport staff and school leadership.",
    {
      q: "Is live real-time bus map and child boarding tracking available today?",
      a: "Not yet. Vehicle compliance documents, GPS connectivity health, and speed compliance tracking work today; live route-stop and student boarding updates are upcoming.",
    },
    ["vehicle-tracking", "gate-and-assets", "role-portals"],
    [
      ["GPS", "Health check"],
      ["Docs", "Expiry alerts"],
      ["Upcoming", "Live boarding"],
    ],
  ),
  M(
    "hostel-management",
    "Hostel Management",
    "campus-resources",
    "planned",
    "BedDouble",
    "Planned: rooms, boarder assignments, warden rosters, and hostel billing.",
    "Residential schools currently track dormitory beds and warden handovers separately from student profiles.",
    "Planned on our roadmap: room inventory, boarder room allocation, hostel fee linkage, and guarded visitor logs connected with student records.",
    [
      ["Room Allocation", "Planned: assign beds and wings cleanly per session."],
      ["Boarder Directory", "Planned: guardian and emergency contacts tied to student records."],
      ["Hostel Fee Billing", "Planned: unified fee invoices alongside tuition."],
      ["Warden Handover Logs", "Planned: roll-call and exit approvals."],
    ],
    [
      "Define hostel blocks and rooms.",
      "Assign resident students.",
      "Link boarding fees to family invoices.",
      "Track roll-call and leave passes.",
    ],
    ["School administrators", "Principal"],
    "Planned capability; not yet released.",
    {
      q: "Is hostel room management available today?",
      a: "No. Hostel Management is planned and has no confirmed release date yet.",
    },
    ["student-management", "fee-management", "health-management"],
    [
      ["Planned", "No release date"],
      ["Profile", "Future link"],
      ["Fees", "Future sync"],
    ],
  ),

  // ---- AI, Campus Intelligence & Governance ----
  M(
    "school-ai-companion",
    "School AI Companion & Knowledge Studio",
    "intelligence-governance",
    "available",
    "Bot",
    "Bilingual EN / हिन्दी school assistant grounded strictly in your school's approved circulars and handbook.",
    "Parents call the school desk repeatedly for holiday dates, fee rules, and uniform timings, while staff hunt through folders—yet generic AI tools risk making up answers or leaking private data.",
    "Delivers a personalised school-named assistant grounded strictly in your uploaded circulars and handbook—serving prospective families safely on the public website and role-verified staff, teachers, students, and parents inside portals, managed from the Principal's Knowledge Studio.",
    [
      ["Public vs Portal Separation", "Website visitors only search public school notices and calendars; signed-in parents only receive answers about their own linked children."],
      ["Bilingual EN / हिन्दी", "Switch smoothly between English and Hindi on desktop, mobile, and full workspace views."],
      ["Cited & Honest Responses", "Every reply cites the school circular or policy it read from—and refuses cleanly if no verified document covers the question."],
      ["Knowledge Base Studio", "Dedicated studio for principals and admins to upload, review, update, and archive school policies cleanly."],
    ],
    [
      "School admins upload and verify handbooks, circulars, and calendars in Knowledge Studio.",
      "Prospective parents ask admissions and timing questions on the public website.",
      "Signed-in students, parents, teachers, and principals ask role-safe questions inside portals.",
      "Every reply names its exact verified school source.",
    ],
    ["Principal", "School administrators", "Teacher", "Student", "Parent"],
    "Public site answers draw only from documents marked public; portal questions respect strict family, class, and school isolation and mask sensitive personal details.",
    {
      q: "Could a public website visitor ever ask the AI about a student's grades or fees?",
      a: "Never. The public website assistant has zero access to student or fee records and answers strictly from public school notices and handbooks.",
    },
    ["institutional-ai", "role-portals", "admission-management"],
    [
      ["Grounded", "School docs only"],
      ["EN / हि", "Bilingual"],
      ["2 Scopes", "Public + Portal"],
    ],
  ),
  M(
    "institutional-ai",
    "Institutional AI Workspace",
    "intelligence-governance",
    "available",
    "Sparkles",
    "Ask plain English or Hindi questions about school figures, review morning briefs, and approve drafts safely.",
    "School leaders want instant answers about fees, attendance, and admissions without trusting AI to invent numbers or send messages to parents unapproved.",
    "Lets principals and admins ask plain English or Hindi questions against verified school figures, assemble daily Executive Briefs, review draft circulars or substitute plans, and control monthly school AI usage limits.",
    [
      ["Daily Executive Brief", "Summarises attendance, fee collections, admissions, exams, and staff leave from live verified records."],
      ["Plain-Language School Q&A (EN / हिन्दी)", "Ask natural questions in English or Hindi and receive clear tables backed directly by live records."],
      ["Human-Approved Drafts Only", "Draft circulars, parent replies, and substitute plans always wait for explicit Principal approval—never auto-sent."],
      ["Usage Limits & Circular Sync", "Set monthly AI usage budgets per school and sync published circulars smoothly."],
    ],
    [
      "Principal opens the AI Workspace to generate the day's Executive Brief or ask a question.",
      "DronaIQ gathers verified numbers directly from live school services.",
      "Any proposed circular draft waits quietly in the review queue for approval or dismissal.",
      "Every question and approval is recorded transparently within school usage caps.",
    ],
    ["Principal", "School administrators"],
    "Only authorised leadership can run executive AI queries, review drafts, or adjust school usage limits.",
    {
      q: "Can AI send a circular or fee message to parents automatically?",
      a: "No. By design, AI only prepares drafts for human review; approving a draft records your decision and never triggers automatic mass messages.",
    },
    ["school-ai-companion", "ops-intelligence", "reports-and-mis"],
    [
      ["EN / हि", "Plain questions"],
      ["Briefs", "Human review"],
      ["Capped", "Usage guard"],
    ],
  ),
  M(
    "ops-intelligence",
    "Campus Operational Intelligence",
    "intelligence-governance",
    "available",
    "Radar",
    "Daily 7-area campus health scans, early-warning alerts, and honest data-freshness checks.",
    "Small blind spots—uncovered classes, expiring equipment contracts, overdue library books, unclosed gate passes, or outdated records—quietly build into disruptions.",
    "Continuously checks seven school areas—staff cover, gate activity, student welfare trends, store inventory, library loans, campus assets, and data currency—to surface clear early warnings with a transparent 0–100 campus health view.",
    [
      ["Explainable Campus Health Score", "Combines weighted checks across operational areas only when recent school records are present."],
      ["Honest Waiting-for-Records Status", "Never fakes a 100% green score when records are missing or stale—clearly marking areas as waiting for records."],
      ["Seven Daily Operational Checks", "Spots staff leave clusters, uncovered periods, low uniforms/stock, expiring AMCs, overdue books, and gate alerts."],
      ["Team Review Queue", "Principals and office staff acknowledge, resolve, or dismiss alerts cleanly with resolution notes."],
    ],
    [
      "Daily sweeps or on-demand checks evaluate all seven operational areas.",
      "Freshness checks verify record currency before calculating any health score.",
      "Priority prompts appear with clear, privacy-safe evidence in the review queue.",
      "Principals or coordinators resolve items with an audited action note.",
    ],
    ["Principal", "School administrators"],
    "Visible strictly to principals and authorised school operations staff inside that campus.",
    {
      q: "What happens if one department has not entered recent records yet?",
      a: "That area is clearly marked as waiting for records rather than guessed. DronaIQ never displays missing data as healthy.",
    },
    ["institutional-ai", "gate-and-assets", "hr-and-payroll"],
    [
      ["7 Areas", "Daily checks"],
      ["Honest", "No fake 100%"],
      ["Audited", "Team queue"],
    ],
  ),
  M(
    "principal-command-centre",
    "Principal Command Centre & 9 AM Pulse",
    "intelligence-governance",
    "available",
    "LayoutDashboard",
    "The morning cockpit bringing Principal Workspace metrics, early warnings, AI briefs, and 9 AM Pulse together.",
    "Principals ask five people for separate status updates every morning only to hear about urgent gaps after school starts.",
    "Brings fee collections, overdue ageing, admissions progress, exam status, pending approvals, Campus Operational Intelligence, Executive Briefs, and the optional 9 AM WhatsApp Pulse into one leadership hub.",
    [
      ["Principal Command Workspace", "Fees, admissions funnel, exam progress, and pending approvals in a single morning view."],
      ["9 AM WhatsApp Pulse (Add-on)", "A concise 5-line morning summary sent to the principal's WhatsApp before school assembly."],
      ["Seamless Leadership Tabs", "Move smoothly between Campus Overview, Health Scans, AI Briefs, and Knowledge Studio."],
      ["Indian School Clarity", "Formatted consistently in Indian Rupees and Indian Standard Time."],
    ],
    [
      "Principal reads the 9 AM WhatsApp Pulse or opens the Principal Command Workspace.",
      "Review pending Transfer Certificates, refunds, leave approvals, and early warnings.",
      "Drill straight into plain-language Q&A or campus health scans when needed.",
      "Approve or follow up directly from one screen.",
    ],
    ["Principal", "School trust"],
    "Accessible strictly to verified Principal and senior leadership accounts for that school.",
    {
      q: "Is the WhatsApp 9 AM Pulse included or an optional add-on?",
      a: "The full in-app Principal Command Workspace is included as standard; automated WhatsApp delivery at 9 AM is an optional WhatsApp Business add-on.",
    },
    ["ops-intelligence", "institutional-ai", "whatsapp"],
    [
      ["9 AM", "Morning Pulse"],
      ["Live", "Command Hub"],
      ["Unified", "AI + Alerts"],
    ],
  ),
  M(
    "cbse-disclosure",
    "CBSE Appendix IX Public Disclosure",
    "intelligence-governance",
    "available",
    "FileCheck",
    "Mandatory public disclosure page built into your school site with 60, 30, and 7-day expiry alerts.",
    "Appendix IX disclosure pages often fall out of date after affiliation inspections while fire safety or building certificates expire unnoticed.",
    "Maintain Appendix IX fields and safety certificates once in your school office; your public school website updates its Mandatory Public Disclosure page automatically while sending expiry alerts at 60, 30, and 7 days.",
    [
      ["Structured Appendix IX Sections", "General school details, affiliation/safety certificates, academic results, faculty summary, and infrastructure."],
      ["Connected Disclosure Page", "Automatically published cleanly on your school website's mandatory disclosure page."],
      ["60 / 30 / 7-Day Expiry Alerts", "Timely reminders before fire, water, building, or affiliation documents lapse."],
      ["Inspection Readiness", "See missing or expiring fields clearly ahead of board checks."],
    ],
    [
      "Enter Appendix IX records and upload current certificate documents.",
      "Publish straight to your school website's public disclosure page.",
      "Receive automatic 60, 30, and 7-day reminders before certificates expire.",
      "Replace renewed documents once and keep the site current.",
    ],
    ["Principal", "School administrators"],
    "Only authorised office roles can edit disclosure records; the published Mandatory Disclosure page is intentionally public.",
    {
      q: "Does using DronaIQ automatically guarantee CBSE statutory compliance?",
      a: "No software can guarantee statutory compliance on its own. DronaIQ organises every Appendix IX field, hosts the public page, and triggers expiry alerts; accuracy and renewals remain the school's responsibility.",
    },
    ["dpdp-consent-vault", "certificate-management", "principal-command-centre"],
    [
      ["Appendix IX", "Public page"],
      ["60/30/7", "Expiry alerts"],
      ["Included", "Base plan"],
    ],
  ),
  M(
    "dpdp-consent-vault",
    "DPDP Consent Vault & Privacy Safeguards",
    "intelligence-governance",
    "available",
    "Lock",
    "Guardian consent tracking for school photos, promotional notices, and audited student privacy.",
    "Schools publish campus photographs or send promotional outreach without verifiable parent consent records or ironclad school data boundaries.",
    "Records parent permissions per student and purpose, automatically blocks public website photo galleries lacking guardian consent, masks personal details inside AI prompts, and keeps unalterable audit trails across strictly isolated school environments.",
    [
      ["Parent Consent per Purpose", "Track clear permission states for photo publishing, outreach messages, and withdrawal requests."],
      ["Consent-Gated Photo Publishing", "Campus photographs without recorded parent consent cannot be published on public galleries."],
      ["Complete Privacy Audit Trail", "Records who viewed sensitive profiles or updated permissions, with timestamps."],
      ["Bilingual Readiness Self-Check", "Includes an online English and Hindi school privacy readiness check."],
    ],
    [
      "Record or import parent consent decisions by purpose.",
      "Photo publishing and outreach workflows check consent automatically before proceeding.",
      "Consent withdrawal stops future public use immediately.",
      "Review consent logs anytime during leadership or compliance checks.",
    ],
    ["Principal", "School administrators", "Parent"],
    "Strict per-school data isolation ensures no school can ever see another school's records, and privacy checks are enforced automatically across the platform.",
    {
      q: "Is the DPDP Consent Vault an extra paid add-on?",
      a: "No. Guardian consent tracking and privacy safeguards are included in the Base plan for every school.",
    },
    ["cbse-disclosure", "school-ai-companion", "health-management"],
    [
      ["Consent", "Photo gated"],
      ["Private", "School isolated"],
      ["Audited", "Immutable log"],
    ],
  ),
  M(
    "multi-campus",
    "Multi-Campus Trust Roll-Up",
    "intelligence-governance",
    "planned",
    "Network",
    "Planned: unified trust summary across separately isolated campus workspaces.",
    "Educational trusts running multiple campuses combine fee, admission, and operational numbers by hand across separate school logins.",
    "Currently, every campus operates safely inside its own completely isolated school environment. An explicit trust-level overview combining key metrics across branches is planned on our roadmap.",
    [
      ["Trust Branch Switcher", "Planned: view branch metrics together from one trust account."],
      ["Strict Campus Separation", "Every campus retains independent data isolation and permissions."],
      ["Compliance Roll-Up", "Planned: inspect Appendix IX and certificate expiry across every branch."],
      ["Audited Cross-Branch View", "Planned: explicit permission-logged leadership access."],
    ],
    [
      "Run each school smoothly in its own isolated DronaIQ workspace today.",
      "Planned: connect multiple campuses under one educational trust group.",
      "Compare collections, admissions, and disclosure health across branches.",
      "Keep every campus boundary audited.",
    ],
    ["School trust"],
    "Planned capability; today each campus runs cleanly in its own dedicated workspace.",
    {
      q: "Can a school trust run multiple campuses on DronaIQ today?",
      a: "Yes—each campus can be launched inside its own strictly isolated school workspace today, while a combined multi-campus executive dashboard is planned.",
    },
    ["principal-command-centre", "reports-and-mis", "admission-management"],
    [
      ["Isolated", "Per school"],
      ["HQ", "Fast setup"],
      ["Planned", "Trust roll-up"],
    ],
  ),
];

export const moduleBySlug = (s: string) => MODULES.find((m) => m.slug === s);
export const modulesIn = (c: CategoryId) => MODULES.filter((m) => m.category === c);

// ---------------- Solutions ----------------
export interface Solution {
  slug: string;
  name: string;
  icon: string;
  tagline: string;
  value: string;
  highlights: [string, string, string][];
  modules: string[];
  day: [string, string][];
}

export const SOLUTIONS: Solution[] = [
  {
    slug: "principals",
    name: "Principals",
    icon: "UserCheck",
    tagline: "Lead with campus health scores, morning AI briefs, and quiet clarity.",
    value: "A principal's time belongs with teachers and students—not chasing status reports. DronaIQ brings together your daily Principal Command Workspace with 7-area early-warning scans, morning Executive Briefs, plain English or Hindi Q&A, Knowledge Studio, and the 9 AM WhatsApp Pulse.",
    highlights: [
      ["Radar", "Operational Early Warnings", "Automated daily scans catch uncovered classes, overdue books, low uniform stock, and expiring equipment AMCs early."],
      ["Sparkles", "Executive Briefs & Plain Q&A", "Ask plain English or Hindi questions about school figures and review drafted circulars cleanly before approval."],
      ["Sunrise", "9 AM WhatsApp Pulse", "Five crisp morning metrics delivered to your phone before school assembly (with optional WhatsApp Business add-on)."],
    ],
    modules: ["principal-command-centre", "ops-intelligence", "institutional-ai", "cbse-disclosure"],
    day: [
      ["Morning", "Read the 9 AM WhatsApp Pulse or open your Executive Brief."],
      ["Assembly", "Check Campus Health Alerts for uncovered classes or urgent issues."],
      ["Midday", "Approve pending Transfer Certificates, refunds, leave requests, or AI drafts."],
      ["Weekly", "Ask school revenue, admissions, and Appendix IX questions in English or Hindi."],
    ],
  },
  {
    slug: "administrators",
    name: "Administrators",
    icon: "ClipboardList",
    tagline: "Admissions, student records, HR, front gate, library, and compliance — unified.",
    value: "School offices leave fragmented paper registers behind. Manage website enquiries through one-click enrolment, bulk student onboarding, staff leave and payroll, visitor gate passes, store stock, certificates, and your AI Knowledge Base from one calm desk.",
    highlights: [
      ["UserPlus", "Admissions & Enrolment", "Follow website enquiries straight through formal applications to one-click section placement."],
      ["DoorOpen", "Campus Gate, Stock & Library", "Control visitor sign-ins, student early-exit passes, uniform stock, library loans, and campus assets."],
      ["FileCheck", "Compliance & AI Knowledge Base", "Maintain CBSE Appendix IX, DPDP parent consent, and keep approved circulars synced for families."],
    ],
    modules: ["admission-management", "student-management", "gate-and-assets", "cbse-disclosure"],
    day: [
      ["Morning", "Approve gate passes, incoming admissions enquiries, and staff leave requests."],
      ["Midday", "Prepare Transfer Certificates and verify store stock audits."],
      ["Afternoon", "Publish newly signed school circulars to the School AI Companion."],
      ["Month End", "Process payroll runs, bank transfer files, and certificate expiry checks."],
    ],
  },
  {
    slug: "teachers",
    name: "Teachers",
    icon: "GraduationCap",
    tagline: "A dedicated Teacher Workspace built around daily teaching—zero register chaos.",
    value: "Teachers get a calm daily workspace with today's class timetable, quick roll-call, homework assignments, term mark entry, class learning-gap support, and parent messaging that respects evening quiet hours.",
    highlights: [
      ["CalendarCheck", "Class Attendance & Schedule", "See upcoming periods immediately and submit section roll-call in seconds."],
      ["Brain", "Homework, Marks & Learning Gaps", "Assign homework, record exam scores cleanly, and spot topics where learners need extra support."],
      ["MessageCircle", "Quiet-Hours Parent Messaging", "Communicate with parents smoothly while protecting teacher evenings from after-hours pings (8 PM – 7 AM IST)."],
    ],
    modules: ["role-portals", "attendance-management", "homework-and-academic-intel", "assessment-management"],
    day: [
      ["Morning", "Open your Teacher Workspace to check today's timetable and mark roll-call."],
      ["Between Periods", "Publish section homework or check student submissions."],
      ["Afternoon", "Record test marks and reply to parent queries before evening quiet hours."],
      ["Term End", "Review class insights and sign off published report cards."],
    ],
  },
  {
    slug: "accounts-teams",
    name: "Accounts Teams",
    icon: "Receipt",
    tagline: "UPI fee settlement, double-entry ledgers, budgets, vendor bills, and payroll in one place.",
    value: "Accounts teams work with exact rupee-and-paise accuracy across fee receipts, online gateway payments, dual-approval refunds, double-entry journals, bank reconciliation, three-way vendor matching, payroll bank sheets, and optional TallyPrime vouchers.",
    highlights: [
      ["Wallet", "UPI & Online Fee Settlement", "Partial receipts settle oldest dues automatically; issue dual-copy A4 fee receipts anytime."],
      ["Landmark", "Built-In Accounting & Purchasing", "Chart of accounts, balanced journals, departmental budgets, vendor purchase checks, and cash-flow outlooks."],
      ["FileSpreadsheet", "TallyPrime & Payroll Bank Files", "Sync receipt vouchers to TallyPrime (optional add-on) and download monthly salary NEFT sheets."],
    ],
    modules: ["fee-management", "accounting-and-procurement", "hr-and-payroll", "accounting"],
    day: [
      ["Morning", "Review yesterday's settled UPI and gateway fee collections."],
      ["Midday", "Match bank entries and verify vendor bills against goods received."],
      ["Afternoon", "Process approved refunds or review TallyPrime voucher postings."],
      ["Month End", "Lock monthly payroll, close accounting periods, and check trial balance."],
    ],
  },
  {
    slug: "parents",
    name: "Parents",
    icon: "Users",
    tagline: "Clear attendance, transparent ClearPay fees, report cards, circulars, and helpful school AI.",
    value: "Parents sign into one family portal to switch smoothly between enrolled children, check daily attendance, understand every itemised rupee in ClearPay fees, download verified receipts and report cards, read circulars, message teachers, and ask the bilingual School AI Companion.",
    highlights: [
      ["IndianRupee", "ClearPay Fee & Receipt Clarity", "Understand fee heads, concessions, late fees, previous payments, and confirmed A4 receipts at a glance."],
      ["CalendarCheck", "Attendance, Homework & Report Cards", "Follow daily attendance, homework due dates, and published term results per child."],
      ["Bot", "Bilingual Parent AI Companion", "Ask school calendar, uniform, or notice questions in English or हिन्दी strictly for your own children."],
    ],
    modules: ["role-portals", "fee-management", "school-ai-companion", "dpdp-consent-vault"],
    day: [
      ["Morning", "Check attendance updates and today's official school notices."],
      ["Afternoon", "See upcoming homework deadlines and unit test dates per child."],
      ["Fee Window", "Review transparent fee breakdowns and receipts inside ClearPay."],
      ["Any Time", "Ask the School AI Companion or update DPDP photo consent."],
    ],
  },
  {
    slug: "students",
    name: "Students",
    icon: "Backpack",
    tagline: "A clean Student Workspace linking daily timetable, homework, exams, houses, and clubs.",
    value: "Students stay organised throughout the school week—viewing today's timetable, upcoming homework deadlines, exam schedules, published A4 report cards, house standings, and their role-safe School AI Companion.",
    highlights: [
      ["CalendarClock", "Today's Timetable & Homework", "Never miss a period change or assignment deadline with clear IST due indicators."],
      ["FileText", "Published Marks & Report Cards", "Track term marks, grades, and personal academic progress cleanly."],
      ["Trophy", "Houses, Clubs & AI Companion", "Follow house competitions and ask school-handbook questions from a student-safe assistant."],
    ],
    modules: ["role-portals", "homework-and-academic-intel", "report-cards", "activities-and-houses"],
    day: [
      ["Morning", "Open your Student Workspace for today's period timetable."],
      ["After School", "Check pending homework and submit completed assignments."],
      ["Exam Prep", "Track term exam dates and verify syllabus notices cleanly."],
      ["Term End", "Download published report cards and check house points."],
    ],
  },
  {
    slug: "school-trusts",
    name: "School Trusts",
    icon: "Landmark",
    tagline: "Strict per-campus data isolation today; combined trust oversight planned.",
    value: "Trusts launch and govern multiple schools safely with streamlined campus onboarding and strict per-school isolation so no campus can ever view another school's records. Each campus operates cleanly on its own workspace today, with an aggregated multi-branch executive roll-up planned.",
    highlights: [
      ["ShieldCheck", "Strict Per-School Isolation", "Ironclad boundaries ensure complete separation between campuses for students, staff, and finances."],
      ["FileCheck", "Consistent CBSE Disclosure", "Every school branch maintains Appendix IX public disclosures cleanly on its own microsite."],
      ["Network", "Trust Roll-Up (Planned)", "Combined multi-campus executive summaries are planned on our governance roadmap."],
    ],
    modules: ["multi-campus", "cbse-disclosure", "principal-command-centre", "reports-and-mis"],
    day: [
      ["Onboarding", "Launch a dedicated isolated workspace for each branch."],
      ["Monthly", "Confirm each school's Appendix IX and DPDP readiness."],
      ["Financials", "Review per-campus accounting statements and departmental budgets."],
      ["Always", "Maintain airtight data separation between institutions."],
    ],
  },
];
export const solutionBySlug = (s: string) => SOLUTIONS.find((x) => x.slug === s);

// ---------------- Integrations ----------------
export const INTEGRATION_FLOW = ["Explore", "View capabilities", "Connect", "Configure", "Activate"] as const;

export interface Integration {
  slug: string;
  name: string;
  icon: string;
  status: Status;
  tagline: string;
  summary: string;
  caps: [string, string][];
  account: string;
  fees: string;
  steps: string[];
}

export const INTEGRATIONS: Integration[] = [
  {
    slug: "whatsapp",
    name: "WhatsApp Business",
    icon: "MessageCircle",
    status: "addon",
    tagline: "Fee, admission, and Principal 9 AM Pulse alerts sent from your school's own WhatsApp number.",
    summary: "Send approved template alerts from your school's own verified WhatsApp Business Account with live delivery tracking and a prepaid balance guard that never builds surprise charges.",
    caps: [
      ["Fee & Attendance Alerts", "Trigger approved utility notifications for verified school updates."],
      ["Principal 9 AM Digest", "Deliver the concise morning Pulse summary straight to the principal."],
      ["Clear Delivery Status", "Track sent, delivered, and read statuses cleanly inside your console."],
      ["Prepaid Wallet Protection", "Pauses sends cleanly when balance is low so schools never receive surprise bills."],
    ],
    account: "Requires your school's own verified Meta WhatsApp Business Account and sender number.",
    fees: "WhatsApp message charges are managed through a transparent prepaid INR wallet with zero unexpected overdrafts.",
    steps: [
      "Enable the WhatsApp Business add-on.",
      "Connect your verified Meta WhatsApp Business credentials securely.",
      "Choose your approved school message templates.",
      "Select parent and principal notification events.",
      "Track message delivery and wallet balance anytime.",
    ],
  },
  {
    slug: "tallyprime",
    name: "TallyPrime",
    icon: "FileSpreadsheet",
    status: "addon",
    tagline: "Fee receipts automatically synced into TallyPrime as balanced vouchers.",
    summary: "Stop re-typing daily fee receipts between systems. A small Windows connector picks up confirmed fee receipts from your school queue and posts balanced receipt vouchers straight into TallyPrime.",
    caps: [
      ["Duplicate-Free Vouchers", "Each fee receipt carries a unique voucher reference so it posts cleanly once."],
      ["Ledger Head Mapping", "Match your school fee categories directly to your TallyPrime account heads."],
      ["Reliable Sync Queue", "Monitors pending, posted, and retry status with clear confirmation."],
      ["School-Controlled Keys", "Issue and revoke connector access directly from your admin desk."],
    ],
    account: "Requires your school's own TallyPrime licence on Windows alongside the DronaIQ connector.",
    fees: "TallyPrime software licensing is procured directly from Tally Solutions or local partners.",
    steps: [
      "Create a TallyPrime connector key inside Integrations.",
      "Install the lightweight connector beside TallyPrime on your accounts PC.",
      "Map student fee heads to your TallyPrime ledgers.",
      "Let verified fee receipts post automatically.",
      "Verify voucher confirmation logs anytime.",
    ],
  },
  {
    slug: "payment-gateways",
    name: "Payment Gateways (Razorpay / Cashfree / UPI)",
    icon: "CreditCard",
    status: "addon",
    tagline: "Collect UPI, cards, and net banking with verified settlement and dual-approval refunds.",
    summary: "Supports Razorpay, Cashfree, and UPI checkouts with verified payment confirmation, duplicate-event protection, automatic oldest-due-first fee settlement, and separate approval for refunds.",
    caps: [
      ["Family-Safe Order Creation", "Parents can initiate payments only for their own verified enrolled children."],
      ["Automatic Ledger Settlement", "Confirmed payments credit student fee balances and bank reconciliation automatically."],
      ["Dual-Approval Refunds", "Refund requests require separate review and approval before release."],
      ["Clean Audit Trail", "Duplicate provider notices are handled safely without double-counting."],
    ],
    account: "Requires a school merchant account with Razorpay, Cashfree, or a supported UPI gateway.",
    fees: "Gateway transaction charges (MDR) are billed directly by your payment gateway provider.",
    steps: [
      "Enter your merchant keys and signing credentials securely.",
      "Choose which fee categories accept online payment.",
      "Parents pay seamlessly via UPI, card, or net banking.",
      "Confirmed payments settle oldest dues first automatically.",
      "Reconcile settlements directly inside Finance.",
    ],
  },
  {
    slug: "biometric",
    name: "Biometric Attendance (eSSL / ZKTeco)",
    icon: "Fingerprint",
    status: "addon",
    tagline: "Direct Wi-Fi / 4G attendance punch sync from eSSL and ZKTeco terminals — zero fingerprint storage.",
    summary: "Compatible eSSL and ZKTeco terminals push check-in and check-out timings straight over school Wi-Fi or 4G, matching terminal PINs to student profiles without saving fingerprint or face images inside DronaIQ.",
    caps: [
      ["Direct Cloud Push", "Terminals connect over standard Wi-Fi or 4G without requiring fixed static IPs."],
      ["Privacy-First Data Minimisation", "Fingerprint and facial scans stay only on the hardware; DronaIQ keeps time stamps only."],
      ["PIN-to-Student Matching", "Matches terminal user IDs directly to enrolled student and staff profiles."],
      ["Per-Campus Device Controls", "Register and monitor individual campus terminals cleanly."],
    ],
    account: "Requires compatible eSSL or ZKTeco attendance terminals with local power and internet access.",
    fees: "Biometric hardware and local installation are arranged separately with hardware vendors.",
    steps: [
      "Add each terminal's serial number inside DronaIQ.",
      "Configure the terminal push address to your school campus link.",
      "Match terminal PINs to student or staff records.",
      "Receive arrival and departure timings automatically.",
      "View synced attendance in daily school registers.",
    ],
  },
  {
    slug: "vehicle-tracking",
    name: "Vehicle Compliance & GPS Connectivity Health",
    icon: "Bus",
    status: "addon",
    tagline: "Vehicle compliance tracking and GPS connectivity health live today; live bus routes and boarding upcoming.",
    summary: "Connects with your existing compliant school bus trackers to monitor daily GPS connectivity health, camera readiness, 40 km/h speed-governor compliance, overspeed alerts, and contractor documents—without storing raw child location history. Live route stops and student boarding updates are designed and upcoming.",
    caps: [
      ["GPS Connectivity & Camera Health", "Measures daily tracker connectivity uptime and on-board CCTV health per bus."],
      ["Speed Compliance File", "Flags overspeed events and tracks 40 km/h speed-governor certification."],
      ["Fleet & Crew Document Alerts", "Tracks vehicle fitness, insurance, police verification, and medical certificates."],
      ["Live Routes & Boarding (Upcoming)", "Parent pickup/drop timelines and student boarding events are designed and upcoming."],
    ],
    account: "Requires compatible bus GPS trackers and SIM data plans from your school's fleet provider.",
    fees: "Vehicle trackers, SIM cards, and hardware vendor subscriptions are paid directly to fleet hardware vendors.",
    steps: [
      "Register contractor buses, drivers, and attendants in Transport Compliance.",
      "Connect partner credentials for your existing fleet GPS vendor.",
      "Monitor daily GPS connectivity health and overspeed compliance.",
      "Track expiring vehicle fitness and driver verification documents cleanly.",
    ],
  },
  {
    slug: "sms-and-email",
    name: "TRAI DLT SMS & Broadcast Studio",
    icon: "Mail",
    status: "planned",
    tagline: "WhatsApp and in-app circulars work today; TRAI DLT SMS broadcasts are upcoming.",
    summary: "System sign-in OTP emails, WhatsApp template alerts, and in-app parent circulars work today. Full TRAI DLT template registration, SMS provider connections, and bulk broadcast dispatch are designed in our communications studio and upcoming.",
    caps: [
      ["TRAI DLT Entity & Sender Sync", "Upcoming."],
      ["DLT SMS Vendor Integration", "Upcoming alongside existing WhatsApp Business support."],
      ["Quiet Hours & Consent Preflight", "Built-in quiet-hours and consent verification safeguards ready for release."],
      ["Broadcast Delivery History", "Upcoming school-wide dispatch summary."],
    ],
    account: "Will require school TRAI DLT registration, approved headers, and an Indian SMS vendor account.",
    fees: "Telecom DLT and SMS operator charges will pass through transparently per school.",
    steps: [
      "TRAI DLT SMS broadcast delivery is upcoming.",
      "Schools can use WhatsApp Business (add-on) and in-app Circulars today.",
    ],
  },
  {
    slug: "online-examinations",
    name: "Online Examinations",
    icon: "MonitorCheck",
    status: "planned",
    tagline: "Planned: timed online objective tests feeding scores straight into Exam Terms.",
    summary: "Planned roadmap capability to run timed online quizzes and assessments with verified scores flowing directly into your school's Exam Terms. Classroom homework submissions and teacher mark entry for written exams are live today.",
    caps: [
      ["Question Banks", "Planned."],
      ["Timed Online Sessions", "Planned."],
      ["Automatic Score Posting", "Planned sync into Term Exam marks."],
      ["Assessment Audit", "Planned."],
    ],
    account: "Browser and assessment policies are not yet finalised.",
    fees: "No pricing finalised yet.",
    steps: [
      "Use live Exams, Marks Entry & Homework today.",
      "Online test mode has no confirmed release date yet.",
    ],
  },
];
export const integrationBySlug = (s: string) => INTEGRATIONS.find((x) => x.slug === s);

// ---------------- Editorial pages ----------------
export type Embed = "themes" | "form" | "faqs" | "tour" | "demos" | "quotes";
export interface Editorial {
  slug: string;
  name: string;
  icon: string;
  tagline: string;
  sections: { h: string; p: string[] }[];
  embed?: Embed;
  cta: { label: string; href: string };
}

export const WEBSITES: Editorial[] = [
  {
    slug: "school-website-builder",
    name: "DronaIQ Aurora & Website Factory",
    icon: "Globe",
    tagline: "Flagship Aurora school site + 5 classic themes with built-in AI concierge and CBSE disclosure.",
    sections: [
      {
        h: "DronaIQ Aurora Flagship + Five Classic Themes",
        p: [
          "Launch a refined digital campus in an afternoon. Choose our flagship DronaIQ Aurora design—featuring an admissions enquiry desk, academic and campus showcases, notices and holiday calendars, and a public School AI Concierge—or pick from five classic institutional themes.",
        ],
      },
      {
        h: "Your own campus web address, disclosure, and helpful AI",
        p: [
          "Every school receives its own dedicated web address with CBSE Appendix IX public disclosure, search-engine readiness, and safe public AI answers grounded exclusively in public notices you choose to publish.",
        ],
      },
      {
        h: "Hindi and English",
        p: ["School websites, disclosures, and the website AI concierge support both English and हिन्दी cleanly."],
      },
    ],
    cta: { label: "Explore Aurora Demo School", href: "/demo/school" },
  },
  {
    slug: "themes",
    name: "Aurora & Five Classic Themes",
    icon: "Palette",
    tagline: "Flagship DronaIQ Aurora plus Evergreen Heritage, Royal Ivory, Gurukul Amber, Linear Teal, and Scholar Royal.",
    embed: "themes",
    sections: [
      {
        h: "Switch the design without touching school records",
        p: [
          "Move smoothly between themes or choose the flagship DronaIQ Aurora experience while your notices, events, Appendix IX disclosures, and admissions enquiries remain safely intact.",
        ],
      },
    ],
    cta: { label: "Open Aurora Live Demo", href: "/demo/school" },
  },
  {
    slug: "live-demos",
    name: "Live Demos",
    icon: "MonitorPlay",
    tagline: "Preview both the flagship DronaIQ Aurora campus site and the five classic themes.",
    embed: "demos",
    sections: [
      {
        h: "Interactive school previews",
        p: [
          "Open our live DronaIQ Aurora demo school with its integrated public AI assistant, or compare all five classic website presets interactively. Every demo shows clearly labelled sample school data.",
        ],
      },
    ],
    cta: { label: "Start free trial", href: "/signup" },
  },
  {
    slug: "cbse-disclosure-websites",
    name: "CBSE Disclosure Websites",
    icon: "FileCheck",
    tagline: "Mandatory Appendix IX public disclosure, built right into every site.",
    sections: [
      {
        h: "One click from your home page",
        p: [
          "Every DronaIQ school website includes a dedicated Mandatory Public Disclosure page synced automatically from the documents kept current by your school office.",
        ],
      },
      {
        h: "Reminders before documents lapse",
        p: ["Expiring certificates trigger timely alerts at 60, 30, and 7 days."],
      },
      {
        h: "Institutional accountability",
        p: ["DronaIQ organises every field and sends timely reminders; official compliance remains the school's responsibility."],
      },
    ],
    cta: { label: "See sample disclosure page", href: "/demo/mandatory-public-disclosure" },
  },
];

export const RESOURCES: Editorial[] = [
  {
    slug: "product-tour",
    name: "Product Tour",
    icon: "Route",
    tagline: "Every part of your school—portals, academics, finance, AI, and campus operations—connected.",
    embed: "tour",
    sections: [
      {
        h: "Walk through the platform",
        p: [
          "Explore how admissions, student profiles, four role portals, accounting, HR and payroll, governed AI, and operational early warnings fit together inside one strictly isolated school platform.",
        ],
      },
    ],
    cta: { label: "Open Aurora Demo", href: "/demo/school" },
  },
  {
    slug: "guides",
    name: "Guides",
    icon: "BookOpen",
    tagline: "Practical guides written for school principals, administrators, and accounts teams.",
    sections: [
      {
        h: "Start here",
        p: [
          "Clear operational guides created for Indian K-12 leadership teams—covering CBSE Appendix IX readiness and child-data consent governance.",
        ],
      },
    ],
    cta: { label: "Read the CBSE disclosure guide", href: "/resources/cbse-disclosure-guide" },
  },
  {
    slug: "cbse-disclosure-guide",
    name: "CBSE Disclosure Guide",
    icon: "FileCheck",
    tagline: "What the mandatory public disclosure covers, and how to keep Appendix IX current.",
    sections: [
      {
        h: "What it covers",
        p: [
          "CBSE-affiliated schools must keep an updated public disclosure listing general school details, safety and affiliation certificates, board results, faculty profiles, and campus infrastructure.",
        ],
      },
      {
        h: "Why disclosures fall out of date",
        p: ["Web pages often get uploaded once as static files and quietly go stale whenever safety certificates expire or staff rosters change."],
      },
      {
        h: "A reliable routine",
        p: ["Maintain certificates in one system with 60, 30, and 7-day expiry reminders synced straight to your public page."],
      },
    ],
    cta: { label: "Run the readiness check", href: "/dpdp-readiness-check" },
  },
  {
    slug: "dpdp-privacy-guide",
    name: "DPDP & Privacy Guide",
    icon: "Lock",
    tagline: "Children's data minimisation, guardian consent, and practical school governance.",
    sections: [
      {
        h: "Why DPDP matters for K-12 schools",
        p: [
          "India's Digital Personal Data Protection Act places clear duties on schools handling student records, medical profiles, campus photographs, and parent phone numbers.",
        ],
      },
      {
        h: "How DronaIQ protects children's data automatically",
        p: [
          "DronaIQ enforces strict per-school data isolation so no school can ever see another school's records, blocks campus photographs lacking guardian consent from public galleries, strips sensitive identifiers before AI answers, and keeps unalterable audit logs.",
        ],
      },
    ],
    cta: { label: "Run the readiness check", href: "/dpdp-readiness-check" },
  },
  {
    slug: "help-centre",
    name: "Help Centre",
    icon: "LifeBuoy",
    tagline: "Answers on school onboarding, portals, integrations, and support.",
    sections: [
      {
        h: "Reach our onboarding team",
        p: ["Find quick answers in our FAQ, ask Eklavya (our support assistant) from the chat button on any page, or speak with our team in Hindi or English during school setup."],
      },
    ],
    cta: { label: "Read the FAQ", href: "/faq" },
  },
  {
    slug: "faqs",
    name: "FAQs",
    icon: "HelpCircle",
    tagline: "Clear answers school leaders ask before starting a trial.",
    embed: "faqs",
    sections: [],
    cta: { label: "Contact us", href: "/company/contact" },
  },
];

export const COMPANY: Editorial[] = [
  {
    slug: "about",
    name: "About DronaIQ",
    icon: "Compass",
    tagline: "An AI-native operating system and digital campus platform crafted for Indian K-12 schools.",
    sections: [
      {
        h: "Built so schools never run on disconnected spreadsheets",
        p: [
          "Most schools manage websites, admissions enquiries, attendance registers, fee counters, library books, and payroll across separate tools. DronaIQ unites your campus presence, role workspaces, finance and accounting, HR/payroll, and safe institutional AI on one shared school foundation.",
        ],
      },
      {
        h: "Clear boundaries between live and upcoming tools",
        p: [
          "Every available capability is live for schools today, while upcoming additions—such as live bus route boarding alerts and TRAI DLT SMS broadcasts—are clearly labelled so your team always knows what works out of the box.",
        ],
      },
    ],
    cta: { label: "Start free trial", href: "/signup" },
  },
  {
    slug: "why-dronaiq",
    name: "Why DronaIQ",
    icon: "Sparkles",
    tagline: "What sets DronaIQ apart from legacy school software.",
    sections: [
      {
        h: "One foundation, four tailored workspaces",
        p: ["Dedicated daily portals for Principals, Teachers, Students, and Parents—connected smoothly to academics, finance, HR, and campus operations."],
      },
      {
        h: "Grounded AI & Early-Warning Health Scans",
        p: ["Answers grounded strictly in your school's own approved circulars, plain English or Hindi Q&A on live figures, and 7-area daily health scans that never report missing records as green."],
      },
      {
        h: "Built-in privacy and financial controls",
        p: ["Strict per-school data isolation, dual-approval refunds and payroll locks, and automatic guardian photo consent checks."],
      },
    ],
    cta: { label: "Explore Platform", href: "/platform" },
  },
  {
    slug: "our-approach",
    name: "Our Approach",
    icon: "Layers",
    tagline: "Ship what works, keep school records honest, and respect teacher and principal time.",
    sections: [
      {
        h: "Honest reporting at every turn",
        p: ["When a department has not entered recent data, DronaIQ marks it clearly as waiting for records rather than guessing. Upcoming capabilities are always marked Planned."],
      },
      {
        h: "Start focused or adopt campus-wide",
        p: ["Begin with your Aurora website, admissions desk, and ClearPay fees—or roll out academics, accounting, HR payroll, and AI workspaces together."],
      },
    ],
    cta: { label: "Take the Product Tour", href: "/resources/product-tour" },
  },
  {
    slug: "security",
    name: "Security & Privacy",
    icon: "ShieldCheck",
    tagline: "How DronaIQ isolates every campus and safeguards children's records.",
    sections: [
      {
        h: "Strict per-school isolation",
        p: ["Every school runs in an isolated campus environment with role and guardian checks enforced automatically so no school can ever view another school's records."],
      },
      {
        h: "Safe AI & encrypted credentials",
        p: ["Personal student identifiers are removed before AI processing, messaging credentials stay encrypted, and every sensitive change leaves an unalterable audit record."],
      },
      {
        h: "Honest compliance stance",
        p: ["DronaIQ never claims third-party security certifications unless independently audited and published."],
      },
    ],
    cta: { label: "Run the readiness check", href: "/dpdp-readiness-check" },
  },
  {
    slug: "partners",
    name: "Partners",
    icon: "Handshake",
    tagline: "Working alongside school IT, implementation, and accounting partners across India.",
    sections: [
      {
        h: "Implementation & Tally onboarding",
        p: ["If your team helps Indian K-12 schools with TallyPrime accounting, data migration, or IT setups, write to our team."],
      },
    ],
    cta: { label: "Contact us", href: "/company/contact" },
  },
  {
    slug: "contact",
    name: "Contact",
    icon: "Phone",
    tagline: "Book a personalised walkthrough in Hindi or English.",
    embed: "form",
    sections: [
      {
        h: "Walkthroughs tailored to your school",
        p: ["Share your school details and we will arrange a walkthrough of the Aurora campus website, role portals, ClearPay fees, and leadership workspaces."],
      },
    ],
    cta: { label: "Open Aurora Demo", href: "/demo/school" },
  },
];

export const editorialBySlug = (list: Editorial[], s: string) =>
  list.find((x) => x.slug === s);

export const HOME_FAQS: Faq[] = [
  {
    q: "Does DronaIQ cover Teachers, Students, Parents, and full School ERP—or only websites?",
    a: "It covers both. Alongside the flagship Aurora school site and five classic website themes, DronaIQ provides four dedicated portals (Principal, Teacher, Student, Parent), Admissions & One-Click Enrolment, Attendance, Timetable, Homework, Exams & A4 Report Cards, ClearPay Fee Collection, Double-Entry Accounting, HR & Payroll, Library/Welfare/Gate/Assets, Bilingual School AI Companion, and Campus Operational Intelligence.",
  },
  {
    q: "How does DronaIQ keep AI safe around children's data?",
    a: "Website visitors can only search documents and calendars marked public. Signed-in portals restrict answers strictly to verified family or class assignments, remove personal identifiers before model calls, cite exact school circulars, and always require human approval before issuing drafts.",
  },
  {
    q: "Which features are live today versus upcoming?",
    a: "Role portals, admissions, academics, report cards, ClearPay fees, accounting, HR/payroll, library/welfare/gate/assets, vehicle compliance health, bilingual School AI, and Operational Intelligence are live today. Live bus route boarding alerts and TRAI DLT SMS broadcasts are upcoming on our roadmap.",
  },
  {
    q: "Does DronaIQ support Hindi alongside English?",
    a: "Yes. School websites, the DPDP privacy check, the School AI Companion, and plain-language leadership questions support both English and हिन्दी.",
  },
];

// ---------------- Philosophy: Sanskrit quotations ----------------
export interface Quote {
  id: string;
  sa: string;
  sa2?: string;
  translit: string;
  translit2?: string;
  en: string;
  en2?: string;
  source: string;
  context: string;
}

export const QUOTES: Record<
  "vimuktaye" | "vinayam" | "guru" | "matru" | "saraswati" | "jyoti" | "vagartha",
  Quote
> = {
  vimuktaye: {
    id: "vimuktaye",
    sa: "सा विद्या या विमुक्तये।",
    translit: "Sā vidyā yā vimuktaye.",
    en: "True knowledge is that which liberates.",
    source: "Vishnu Purana 1.19.41",
    context: "Education is more than information. It is the foundation of understanding, character and possibility.",
  },
  vinayam: {
    id: "vinayam",
    sa: "विद्या ददाति विनयं विनयाद् याति पात्रताम्।",
    sa2: "पात्रत्वाद् धनमाप्नोति धनाद् धर्मं ततः सुखम्॥",
    translit: "Vidyā dadāti vinayaṃ vinayād yāti pātratām.",
    translit2: "Pātratvād dhanam āpnoti dhanād dharmaṃ tataḥ sukham.",
    en: "Knowledge gives humility; from humility comes worthiness.",
    en2: "From worthiness comes prosperity, from prosperity dharma, and from dharma, happiness.",
    source: "Hitopadesha",
    context: "Education is about character as well as achievement.",
  },
  guru: {
    id: "guru",
    sa: "गुरुर्ब्रह्मा गुरुर्विष्णुः गुरुर्देवो महेश्वरः।",
    sa2: "गुरुः साक्षात् परं ब्रह्म तस्मै श्रीगुरवे नमः॥",
    translit: "Gurur brahmā gurur viṣṇuḥ gurur devo maheśvaraḥ.",
    translit2: "Guruḥ sākṣāt paraṃ brahma tasmai śrī-gurave namaḥ.",
    en: "The teacher is the creator, the sustainer and the transformer of the learner's life.",
    en2: "The teacher is the highest truth made present. Salutations to that teacher.",
    source: "Guru Stotram (traditional guru-vandana)",
    context: "A traditional salutation honouring the teacher in the Guru-Shishya parampara.",
  },
  matru: {
    id: "matru",
    sa: "मातृदेवो भव।",
    sa2: "पितृदेवो भव। आचार्यदेवो भव॥",
    translit: "Mātṛdevo bhava.",
    translit2: "Pitṛdevo bhava. Ācāryadevo bhava.",
    en: "Revere your mother.",
    en2: "Revere your father. Revere your teacher.",
    source: "Taittiriya Upanishad, Shikshavalli 1.11",
    context: "From the convocation address to a graduating student: the family and the teacher are the foundations of learning.",
  },
  saraswati: {
    id: "saraswati",
    sa: "सरस्वति नमस्तुभ्यं वरदे कामरूपिणि।",
    sa2: "विद्यारम्भं करिष्यामि सिद्धिर्भवतु मे सदा॥",
    translit: "Sarasvati namastubhyaṃ varade kāmarūpiṇi.",
    translit2: "Vidyārambhaṃ kariṣyāmi siddhir bhavatu me sadā.",
    en: "Salutations to you, O Sarasvati, giver of boons.",
    en2: "As I begin my studies, may I always find success.",
    source: "Traditional vidyarambha prayer",
    context: "Recited by students at the start of learning. It is a prayer, and is shown here with respect for that context.",
  },
  vagartha: {
    id: "vagartha",
    sa: "वागर्थाविव सम्पृक्तौ वागर्थप्रतिपत्तये।",
    sa2: "जगतः पितरौ वन्दे पार्वतीपरमेश्वरौ॥",
    translit: "Vāgarthāviva sampṛktau vāgarthapratipattaye.",
    translit2: "Jagataḥ pitarau vande Pārvatīparameśvarau.",
    en: "Word and meaning are inseparable, like the two parents of the world.",
    en2: "To understand both word and meaning rightly, I bow to Parvati and Parameshvara.",
    source: "Kalidasa, Raghuvamsha 1.1",
    context: "The opening invocation of Kalidasa's epic poem, on the union of word and meaning.",
  },
  jyoti: {
    id: "jyoti",
    sa: "तमसो मा ज्योतिर्गमय।",
    translit: "Tamaso mā jyotir gamaya.",
    en: "Lead me from darkness to light.",
    source: "Brihadaranyaka Upanishad 1.3.28",
    context: "From the Pavamana mantra.",
  },
};

export const PHILOSOPHY: Editorial[] = [
  {
    slug: "indian-educational-heritage",
    name: "Indian Educational Heritage",
    icon: "BookOpen",
    tagline: "A tradition of learning that is thousands of years old.",
    embed: "quotes",
    sections: [
      {
        h: "Learning as a way of life",
        p: [
          "Indian education has long treated knowledge as more than information. Vidya builds understanding, discipline, and character.",
        ],
      },
      {
        h: "Why it shapes DronaIQ",
        p: [
          "We design school software for calm clarity—supporting teachers, empowering students, reassuring parents, and keeping school governance grounded in truth.",
        ],
      },
    ],
    cta: { label: "Explore the platform", href: "/platform" },
  },
  {
    slug: "guru-shishya-tradition",
    name: "The Guru-Shishya Tradition",
    icon: "Users",
    tagline: "Protecting the teacher's time and the student's growth at the heart of every school.",
    sections: [
      {
        h: "Tools that serve the classroom, never complicate it",
        p: [
          "Teachers belong with students, not trapped inside manual registers or mark-collation sheets.",
        ],
      },
      {
        h: "Where DronaIQ fits",
        p: [
          "DronaIQ unifies the Teacher, Student, Parent, and Principal workspaces alongside complete school operations so every role works calmly from shared truth.",
        ],
      },
    ],
    cta: { label: "See Teacher Solution", href: "/solutions/teachers" },
  },
  {
    slug: "the-future-of-education",
    name: "The Future of Education",
    icon: "Sparkles",
    tagline: "Connected Indian campuses powered by grounded intelligence and transparent trust.",
    sections: [
      {
        h: "AI built responsibly for schools",
        p: [
          "From bilingual School AI Companions grounded in your own verified circulars to campus health scans that never guess 100% when records are missing, intelligence should always serve human school leadership.",
        ],
      },
    ],
    cta: { label: "Take the Product Tour", href: "/resources/product-tour" },
  },
];
