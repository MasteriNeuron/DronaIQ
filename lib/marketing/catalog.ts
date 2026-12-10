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
    "school-magazine-studio",
    "School Magazine & Social Media Studio",
    "campus-resources",
    "addon",
    "BookOpen",
    "A beautifully designed school magazine and newsletters, plus your school's LinkedIn, Facebook, Instagram, YouTube and Google pages run with care.",
    "Every school does remarkable things in a year, but most of it stays inside WhatsApp groups and a notice board. The magazine is put together in a rush every March, social pages go quiet for months, and families searching for a school find little that shows what daily life there is really like.",
    "Teachers drop stories and photos into DronaIQ as the year happens. Our editorial team shapes them into a print-ready magazine and termly newsletters in one of 56 professional styles, and runs your school's social pages on a planned calendar. Nothing is published without the principal's approval, and only photos with recorded parental consent are used.",
    [
      ["Annual magazine", "A print-ready A4 magazine with cover, principal's message, toppers, events, houses, alumni and student writing, plus a web edition on your school site."],
      ["Termly newsletters", "Short, well-designed newsletters every term that go to every family as a PDF and on WhatsApp."],
      ["56 professional styles", "Colour and font sets grouped by mood, from classic navy and gold to soft pastels for junior wings, each checked for readability. Hindi-ready options included."],
      ["Social pages handled", "Your school's LinkedIn, Facebook, Instagram, YouTube, X and Google Business Profile pages kept active with a planned monthly calendar."],
      ["Consent-first photos", "Only photos tagged with verified parental consent in DronaIQ are used, in line with the DPDP Act."],
      ["Monthly report", "A plain-language report each month: what was published, where, and how families responded."],
    ],
    [
      "Pick a style and plan the year's issues and social calendar together.",
      "Teachers upload stories and photos in DronaIQ as events happen.",
      "Our editors write, design and send proofs for review.",
      "The principal approves every issue and post before it goes out.",
      "Publish in print, on the school website, on WhatsApp and on social pages, then review the monthly report.",
    ],
    ["Principal", "Coordinators", "Teachers", "Admin office"],
    "Teachers submit stories; coordinators review; only the principal can approve publishing. The school owns every social account and keeps admin access; DronaIQ works as an editor with access you can remove at any time.",
    {
      q: "Is the magazine and social media service included in the DronaIQ plan?",
      a: "No. It is an optional add-on, priced separately according to the number of issues, newsletters and social pages you want handled. We share a written quote before any work begins.",
    },
    ["activities-and-houses", "role-portals", "whatsapp"],
    [
      ["56", "Magazine styles"],
      ["6", "Social platforms"],
      ["100%", "Principal-approved"],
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
/** A card with an icon: used for highlights and flow steps. `icon` is a key of components/marketing/icons. */
export interface IconCard { icon: string; title: string; text: string }
export interface Editorial {
  slug: string;
  name: string;
  icon: string;
  tagline: string;
  /** Short line above the title in the hero. */
  eyebrow?: string;
  /** Three or four headline facts shown in a strip under the hero. */
  facts?: { value: string; label: string }[];
  /** Icon cards shown before the sections. */
  highlights?: { title: string; intro?: string; items: IconCard[] };
  sections: { h: string; p: string[]; icon?: string; bullets?: string[] }[];
  /** A step-by-step flow, drawn as connected, animated steps. */
  flow?: { title: string; intro?: string; steps: IconCard[] };
  /** Questions answered on this page. */
  faqs?: Faq[];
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
    eyebrow: "Learn",
    tagline: "Practical, step-by-step guides for principals, administrators and accounts teams, written for Indian schools.",
    highlights: {
      title: "Start with the guide you need",
      items: [
        { icon: "FileCheck", title: "CBSE Appendix IX disclosure", text: "What the mandatory public disclosure must contain, and a routine that keeps it current all year." },
        { icon: "Lock", title: "DPDP and children's data", text: "What India's data protection law asks of schools, and how to meet it without extra paperwork." },
        { icon: "IndianRupee", title: "Fee collection by UPI", text: "Move fees from the counter to UPI without losing track of instalments, concessions or receipts." },
        { icon: "ClipboardCheck", title: "CBSE affiliation checklist", text: "The certificates, staffing norms and website items a CBSE school is checked against." },
        { icon: "Route", title: "Product tour", text: "A walk through every DronaIQ workspace, from the website to the principal's Command Centre." },
        { icon: "HelpCircle", title: "FAQ", text: "Plans, the trial, modules, sign-in and support, answered in plain words." },
      ],
    },
    sections: [
      {
        h: "Setting up DronaIQ in your school",
        icon: "Rocket",
        p: ["A first week that works for most schools: choose your website theme, add classes and sections, import students with their parents, add staff, and send invitation links. Fees, exams and the AI can follow once the basics run smoothly."],
        bullets: ["Day 1: website and classes", "Day 2: students and parents", "Day 3: staff and invitations", "Week 2: fees, exams, AI"],
      },
    ],
    flow: {
      title: "Your first week on DronaIQ",
      steps: [
        { icon: "Globe", title: "Website", text: "Choose a theme and publish your school's pages." },
        { icon: "Layers", title: "Classes", text: "Set up classes and sections in one click." },
        { icon: "UserPlus", title: "Students", text: "Add students with their parents, or import a sheet." },
        { icon: "Users", title: "Invite", text: "Send each teacher and parent their sign-in link." },
      ],
    },
    cta: { label: "Read the CBSE disclosure guide", href: "/resources/cbse-disclosure-guide" },
  },
  {
    slug: "cbse-disclosure-guide",
    name: "CBSE Mandatory Public Disclosure (Appendix IX): Format and Checklist",
    icon: "FileCheck",
    eyebrow: "Compliance",
    tagline: "Every item in CBSE's revised Appendix IX format, the documents to upload, the rules behind it, and a routine that keeps your school's disclosure page correct all year.",
    facts: [
      { value: "5 parts", label: "General, documents, results, staff, infrastructure" },
      { value: "15 Feb 2026", label: "Deadline in CBSE Circular 1/2026" },
      { value: "15 Sept", label: "Annual report on the website every year" },
      { value: "60/30/7", label: "Day reminders before a certificate expires" },
    ],
    highlights: {
      title: "The five parts of the revised Appendix IX",
      intro: "CBSE Circular No. 1/2026 (12 January 2026) re-issued the revised Appendix IX format and asked every affiliated school to update its website by 15 February 2026. These are its five parts.",
      items: [
        { icon: "Building2", title: "A. General information", text: "School name, affiliation number, school code, full address with PIN code, principal's name and qualification, school email and phone." },
        { icon: "FileText", title: "B. Documents and information", text: "Eight documents, self-attested by the chairman, manager or secretary and the principal (full list below)." },
        { icon: "Trophy", title: "C. Results and academics", text: "Fee structure, annual academic calendar, SMC and PTA member lists, and the last three years of Class X and XII board results." },
        { icon: "Users", title: "D. Teaching staff", text: "Principal, vice principal, headmistress or headmaster, the number of PGT, TGT and PRT teachers with each one's name, designation and qualification, the teacher-section ratio, special educator and counsellor." },
        { icon: "Landmark", title: "E. Infrastructure", text: "Campus area, number and size of classrooms, labs and library in square metres, internet, girls', boys' and CWSN toilets, and a YouTube link to a video of the school's infrastructure." },
      ],
    },
    sections: [
      {
        h: "The eight documents in Part B",
        icon: "ClipboardList",
        p: ["Part B asks for copies of these documents. Each must be a self-attested copy, signed by the chairman, manager or secretary and by the principal. CBSE warns that a school uploading a document found later not to be genuine is liable for action."],
        bullets: [
          "Affiliation or upgradation letter, and the latest extension of affiliation",
          "Society, trust or company registration and its renewal",
          "No Objection Certificate (NOC) from the State or UT government, where applicable",
          "Recognition certificate under the RTE Act, 2009, and its renewal",
          "Valid building safety certificate as per the National Building Code",
          "Valid fire safety certificate from the competent authority",
          "DEO certificate submitted for affiliation, upgradation or extension, or the school's self-certification",
          "Valid drinking water, health and sanitation certificates, with the water testing report",
        ],
      },
      {
        h: "The rules behind the page",
        icon: "Gavel",
        p: [
          "The disclosure is not a one-off form. CBSE's Affiliation Bye-Laws require it in several places. Clause 2.4.9 asks every affiliated school to keep a website with its affiliation status, infrastructure, teachers and their qualifications, number of students, contact details, copies of transfer certificates issued and fees charged.",
          "Clause 14.5 asks for an annual report (results, teachers and their training, achievements, PTA and SMC activity and more) to be posted on the website before 15 September every year. Clause 5.4 sets the staffing the teacher details are checked against: a pupil-teacher ratio of no more than 30:1, and 1.5 teachers per section, not counting the principal, physical education teacher and counsellor.",
          "CBSE says it will treat non-compliance as a violation of clause 12.2.3, which can lead to a penalty under Chapter 12 of the Bye-Laws.",
        ],
      },
      {
        h: "Where schools usually go wrong",
        icon: "Clock",
        p: ["CBSE's own circular lists the common faults: information not updated at regular intervals, incorrect details, invalid (often expired) documents, and teacher names and qualifications missing altogether. Most of these happen because the disclosure is uploaded once as a set of PDFs and then forgotten until an inspection."],
        bullets: ["A fire or building certificate that expired months ago", "Teachers who left still listed, new ones missing", "Results for the latest year never added", "Fee structure from an earlier session"],
      },
      {
        h: "A routine that keeps it correct",
        icon: "CalendarClock",
        p: ["Keep every certificate in one place with its expiry date, and treat the public page as a view of that record, not a separate upload. In DronaIQ the office adds each item of the revised format once, with a self-attested PDF and an expiry date where there is one; reminders go out 60, 30 and 7 days before a certificate expires, and the school website's disclosure page shows the current version automatically."],
        bullets: ["Every item of the revised format", "Self-attested PDF with each document", "Reminders at 60, 30 and 7 days", "Public page updates itself"],
      },
    ],
    flow: {
      title: "How DronaIQ keeps Appendix IX current",
      steps: [
        { icon: "FileText", title: "Upload", text: "Add each document with its expiry date." },
        { icon: "BellRing", title: "Remind", text: "Alerts at 60, 30 and 7 days before expiry." },
        { icon: "FileCheck", title: "Renew", text: "Upload the new certificate in seconds." },
        { icon: "Globe", title: "Publish", text: "Your public disclosure page updates itself." },
      ],
    },
    faqs: [
      { q: "What is CBSE Appendix IX?", a: "Appendix IX is the format CBSE prescribes for the Mandatory Public Disclosure every affiliated school must publish on its own website. It has five parts: general information, documents and information, results and academics, teaching staff, and school infrastructure." },
      { q: "What is the deadline for the revised Appendix IX format?", a: "CBSE Circular No. 1/2026, dated 12 January 2026, asked schools to update their websites as per the revised Appendix IX format by 15 February 2026. After that the disclosure has to be kept current: CBSE checks for outdated details and invalid documents." },
      { q: "Do the documents need to be attested?", a: "Yes. The Part B documents must be self-attested copies, signed by the chairman, manager or secretary and by the principal." },
      { q: "Which teacher details must be published?", a: "The number of PGT, TGT and PRT teachers and, for each teacher, the name, designation and qualification, plus the principal, vice principal, headmistress or headmaster, the teacher-section ratio, and details of the special educator and the counsellor and wellness teacher." },
      { q: "What happens if a school does not comply?", a: "CBSE says non-compliance will be viewed as a violation of clause 12.2.3 of the Affiliation Bye-Laws, which may lead to a penalty under Chapter 12 of the Bye-Laws." },
      { q: "Can DronaIQ publish the disclosure page for us?", a: "Yes. The school website built on DronaIQ includes an Appendix IX disclosure page filled from the school's own records, with expiry reminders for every certificate. You can see a sample at /demo/mandatory-public-disclosure." },
    ],
    cta: { label: "See a sample disclosure page", href: "/demo/mandatory-public-disclosure" },
  },
  {
    slug: "dpdp-privacy-guide",
    name: "DPDP Act for Schools: What the 2025 Rules Mean for Student Data",
    icon: "Lock",
    eyebrow: "Privacy",
    tagline: "What India's Digital Personal Data Protection Act, 2023 and the DPDP Rules, 2025 ask of schools that hold children's records, the May 2027 date to plan for, and a routine that fits a school office.",
    facts: [
      { value: "Under 18", label: "A child under the Act" },
      { value: "13 Nov 2025", label: "DPDP Rules notified" },
      { value: "13 May 2027", label: "Core duties apply (18 months on)" },
      { value: "₹200 crore", label: "Maximum penalty for breaching duties to children" },
    ],
    highlights: {
      title: "What the law asks of a school",
      intro: "A school that decides what student, parent and staff data to collect, and why, is a Data Fiduciary under the DPDP Act. In practice that comes down to five habits.",
      items: [
        { icon: "UserCheck", title: "Verifiable parental consent", text: "Before processing a child's data, the school needs verifiable consent from a parent or lawful guardian (Section 9(1)), checked as Rule 10 describes." },
        { icon: "ClipboardCheck", title: "A clear notice", text: "Tell parents and staff what you collect, why, and how they can withdraw consent or complain, in plain language." },
        { icon: "Target", title: "Only what you need", text: "Collect each field for a stated purpose, and keep it only as long as that purpose needs it." },
        { icon: "ShieldCheck", title: "Reasonable security", text: "Protect records against breaches, limit access by role, and report a breach to the Board and the people affected." },
        { icon: "Scale", title: "People's rights", text: "Let parents and staff see, correct and erase their data, and answer grievances on time." },
      ],
    },
    sections: [
      {
        h: "The school exemption, and where it stops",
        icon: "Gavel",
        p: [
          "Part A of the Fourth Schedule to the DPDP Rules exempts educational institutions from Section 9(1) (parental consent) and Section 9(3) (no tracking, behavioural monitoring or targeted advertising) in a narrow case: when the processing is limited to tracking and behavioural monitoring for the institution's educational activities, or for the safety of the children enrolled. A transport provider working for the school has a similar exemption, limited to tracking a child's location on the way to and from school.",
          "The exemption does not cover everything a school does. Publishing a child's photo on the website or social media, sharing data with vendors for other purposes, and marketing all sit outside it. Map each purpose before deciding where consent is needed.",
        ],
      },
      {
        h: "The timeline",
        icon: "CalendarClock",
        p: ["The Rules were notified in the Gazette on 13 November 2025. Most duties, including Rule 10 on verifiable parental consent, apply eighteen months later, around 13 May 2027. Check the latest notifications for exact dates. Consent forms, vendor contracts and record-keeping take months to change, so the time to start is now."],
      },
      {
        h: "How DronaIQ helps",
        icon: "ShieldCheck",
        p: ["DronaIQ keeps each school's records isolated from every other school, records guardian consent purpose by purpose in a ledger, blocks a student's photo from the public website unless photo consent is recorded, removes identifiers before AI processing, and keeps an audit log of sensitive changes."],
        bullets: ["Parental consent ledger, purpose by purpose", "Photo consent before publishing", "Access, correction and erasure", "Audit log and breach process"],
      },
      {
        h: "This guide is not legal advice",
        icon: "Scale",
        p: ["It is a practical summary to help school leaders get started, based on the Act and the Rules as notified. For decisions about your school's obligations, take advice from a qualified lawyer. Our free readiness check gives you a starting checklist."],
      },
    ],
    flow: {
      title: "A simple DPDP routine for your school",
      steps: [
        { icon: "ClipboardList", title: "List", text: "Write down what data you collect and why." },
        { icon: "UserCheck", title: "Consent", text: "Record guardian consent at admission, purpose by purpose." },
        { icon: "Lock", title: "Protect", text: "Limit who can see what, by role." },
        { icon: "Scale", title: "Respond", text: "Answer access and erasure requests on time." },
      ],
    },
    faqs: [
      { q: "Does the DPDP Act apply to schools?", a: "Yes. A school decides what personal data of students, parents and staff it collects and why, which makes it a Data Fiduciary under the Digital Personal Data Protection Act, 2023." },
      { q: "Who is a child under the DPDP Act?", a: "Anyone under 18. Before processing a child's personal data, the school needs verifiable consent from the parent or lawful guardian, unless an exemption applies." },
      { q: "When do schools have to comply?", a: "The DPDP Rules were notified on 13 November 2025. Most duties, including verifiable parental consent under Rule 10, apply eighteen months later, around 13 May 2027." },
      { q: "Are schools exempt from parental consent?", a: "Only partly. The Fourth Schedule exempts educational institutions from Sections 9(1) and 9(3) where processing is limited to tracking and behavioural monitoring for educational activities or the safety of enrolled children. Photos on the website, sharing with vendors for other purposes and marketing are not covered." },
      { q: "What is the penalty for getting children's data wrong?", a: "Breach of the additional obligations for children under Section 9 can attract a penalty of up to ₹200 crore. The Data Protection Board sets the actual amount based on the nature, gravity and duration of the breach and how the school responded." },
    ],
    cta: { label: "Run the readiness check", href: "/dpdp-readiness-check" },
  },
  {
    slug: "school-fee-collection-upi",
    name: "School Fee Collection by UPI: A Practical Guide for Indian Schools",
    icon: "IndianRupee",
    eyebrow: "Fees",
    tagline: "How to move fee collection from the counter to UPI without losing track of instalments, concessions, partial payments, receipts or refunds.",
    facts: [
      { value: "UPI", label: "Cards and net banking too" },
      { value: "Oldest due", label: "Settled first, automatically" },
      { value: "Exact paise", label: "No rounding on balances" },
      { value: "A4", label: "Official receipt, two copies" },
    ],
    highlights: {
      title: "What goes wrong at the fee counter",
      items: [
        { icon: "Clock", title: "Queues and cash", text: "Parents take time off to pay, and the office spends days counting and depositing cash." },
        { icon: "Calculator", title: "Partial payments", text: "A parent pays part of a term; the balance, late fee and concession are worked out by hand and often disputed." },
        { icon: "Receipt", title: "Lost receipts", text: "Handwritten receipts go missing, and nobody can show what was paid for which month." },
        { icon: "Undo2", title: "Unclear refunds", text: "Refunds are approved verbally and never reconciled with the accounts." },
      ],
    },
    sections: [
      {
        h: "Set up the fee structure first",
        icon: "ClipboardList",
        p: ["UPI only removes the queue. The accuracy comes from a clean fee structure: fee heads (tuition, transport, activity), the instalment calendar for each class, the late-fee rule, and every concession (sibling, staff ward, merit, RTE) written down once. When this is in the system, a parent's dues are worked out the same way every time."],
        bullets: ["Fee heads per class", "Instalment dates per term", "Late-fee rule", "Each concession and who approves it"],
      },
      {
        h: "Let parents see exactly what they owe",
        icon: "Smartphone",
        p: ["Most fee disputes start because the parent cannot see the breakdown. Show each child's dues head by head, with concessions, fines, what has been paid and the exact balance, before asking for payment. In DronaIQ this is the ClearPay screen in the parent portal; parents with more than one child switch between them in the same account."],
      },
      {
        h: "Apply payments the same way every time",
        icon: "Workflow",
        p: ["Agree one rule for partial payments and let the system apply it. DronaIQ settles a payment against the oldest pending dues first, calculates balances in exact paise, and issues a print-ready A4 receipt in two copies with the amount in figures and words. Payments taken at the office counter go into the same ledger, so the family's balance is always one number."],
      },
      {
        h: "Keep refunds under control",
        icon: "ShieldCheck",
        p: ["A refund should never be one person's decision. In DronaIQ a refund request needs separate approval from the principal or an administrator before it is processed, and payment records cannot be silently changed afterwards."],
      },
      {
        h: "Connect fees to the accounts",
        icon: "Landmark",
        p: ["Every confirmed payment should land in the books without being typed again. DronaIQ posts fee receipts to its double-entry accounts and can export to TallyPrime, so the accounts team reconciles against the bank instead of a register."],
      },
    ],
    flow: {
      title: "A fee cycle on DronaIQ",
      steps: [
        { icon: "ClipboardList", title: "Set up", text: "Fee heads, instalments, late fees and concessions." },
        { icon: "Smartphone", title: "Show", text: "Parents see each child's dues in ClearPay." },
        { icon: "IndianRupee", title: "Pay", text: "UPI, card, net banking or the counter." },
        { icon: "Receipt", title: "Receipt", text: "Oldest dues settled first; A4 receipt issued." },
      ],
    },
    faqs: [
      { q: "Can parents pay part of a term's fee?", a: "Yes. A partial payment is applied to the oldest pending dues first, and the remaining balance, including late fees and concessions, is calculated to the exact paisa." },
      { q: "Which payment methods can parents use?", a: "UPI, debit and credit cards and net banking online, plus payment at the school office counter. All of them go into the same fee ledger." },
      { q: "Does the parent get a receipt?", a: "Yes. Every confirmed payment issues an official A4 receipt in two copies, with the amount in figures and words." },
      { q: "Who can approve a refund?", a: "A refund request needs separate approval from the principal or an administrator before it is processed." },
    ],
    cta: { label: "See how fee collection works", href: "/platform/fee-management" },
  },
  {
    slug: "cbse-affiliation-checklist",
    name: "CBSE Affiliation and Renewal: Documents and Website Checklist",
    icon: "ClipboardCheck",
    eyebrow: "Compliance",
    tagline: "The certificates, staffing norms and website items a CBSE school is checked against for affiliation, upgradation and extension, drawn from the Affiliation Bye-Laws and CBSE's circulars.",
    facts: [
      { value: "8", label: "Documents in Appendix IX Part B" },
      { value: "30 : 1", label: "Maximum pupil-teacher ratio" },
      { value: "1.5", label: "Teachers per section" },
      { value: "15 Sept", label: "Annual report on the website" },
    ],
    highlights: {
      title: "Four things inspectors look at",
      items: [
        { icon: "FileCheck", title: "Valid certificates", text: "Affiliation, registration, NOC, RTE recognition, building safety, fire safety, DEO certificate, and water, health and sanitation certificates, all current." },
        { icon: "Users", title: "Staffing norms", text: "A pupil-teacher ratio within 30:1 and 1.5 teachers per section, plus a special educator and a counsellor and wellness teacher." },
        { icon: "Globe", title: "The school website", text: "A working website with the Appendix IX disclosure, teacher names and qualifications, fees and transfer certificates issued." },
        { icon: "FileText", title: "The annual report", text: "Results, teachers and their training, achievements, PTA and SMC activity, posted before 15 September each year." },
      ],
    },
    sections: [
      {
        h: "Certificates to keep valid",
        icon: "ClipboardList",
        p: ["These are the documents CBSE's Appendix IX asks every school to publish. Each has its own issuing authority and, for several, an expiry date. Keep a self-attested copy, signed by the chairman, manager or secretary and the principal, ready for each one."],
        bullets: [
          "Affiliation or upgradation letter, and the latest extension",
          "Society, trust or company registration and renewal",
          "State or UT NOC, where applicable",
          "RTE Act recognition certificate and renewal",
          "Building safety certificate (National Building Code)",
          "Fire safety certificate",
          "DEO certificate or the school's self-certification",
          "Drinking water, health and sanitation certificates and water test report",
        ],
      },
      {
        h: "Staffing norms",
        icon: "Users",
        p: ["Clause 5.4 of the Affiliation Bye-Laws says the pupil-teacher ratio should not exceed 30:1, and there must be 1.5 teachers per section, not counting the principal, physical education teacher and counsellor. The Appendix IX disclosure asks for the number of PGT, TGT and PRT teachers with each teacher's name, designation and qualification, so the numbers on your website are checked against these norms."],
      },
      {
        h: "The website",
        icon: "Globe",
        p: ["Clauses 2.3.8 and 2.4.9 require a school seeking or holding affiliation to keep its own website with affiliation status, infrastructure, teachers and qualifications, number of students, contact details, copies of transfer certificates issued and fees charged. CBSE Circular No. 1/2026 re-issued the revised Appendix IX format and asked schools to update their websites by 15 February 2026."],
      },
      {
        h: "Keeping it all current",
        icon: "CalendarClock",
        p: ["Most problems are expired certificates and stale teacher lists. DronaIQ keeps each certificate with its expiry date and a self-attested PDF, reminds the office 60, 30 and 7 days before it lapses, and publishes the disclosure page on the school website from the same record."],
      },
      {
        h: "This checklist is a summary",
        icon: "Scale",
        p: ["It is drawn from CBSE's Affiliation Bye-Laws and circulars and is meant as a working checklist. Always check the current Bye-Laws and circulars on the CBSE website before applying for affiliation, upgradation or extension."],
      },
    ],
    faqs: [
      { q: "What is the pupil-teacher ratio required by CBSE?", a: "Clause 5.4 of the Affiliation Bye-Laws says it should not exceed 30:1, with 1.5 teachers per section, excluding the principal, physical education teacher and counsellor." },
      { q: "When must the annual report be on the school website?", a: "Clause 14.5 asks schools to post their annual report on the website before 15 September every year." },
      { q: "Which certificates does CBSE ask schools to publish?", a: "Affiliation or upgradation letter and extension, society or trust registration, NOC where applicable, RTE recognition, building safety, fire safety, the DEO certificate or self-certification, and drinking water, health and sanitation certificates with the water test report." },
    ],
    cta: { label: "Read the Appendix IX guide", href: "/resources/cbse-disclosure-guide" },
  },
  {
    slug: "help-centre",
    name: "Help Centre",
    icon: "LifeBuoy",
    eyebrow: "Help",
    tagline: "Answers for school setup, sign-in, portals, fees and integrations, and every way to reach our team.",
    highlights: {
      title: "Common tasks",
      items: [
        { icon: "UserPlus", title: "Add students and staff", text: "Dashboard, Students & Staff: set up classes once, add students with their parent, add staff and assign classes." },
        { icon: "Mail", title: "Invite teachers and parents", text: "Choose Invite next to a person. Send the one-time link on WhatsApp or email; they sign in with Google or email." },
        { icon: "KeyRound", title: "Sign-in problems", text: "Use Forgot password on the sign-in page, or Continue with Google. Check the spam folder for the confirmation email." },
        { icon: "IndianRupee", title: "Fees and receipts", text: "Dashboard, Fees: generate a UPI QR, record a payment, and see what is due. Receipts sync to TallyPrime when connected." },
        { icon: "Receipt", title: "Plan and billing", text: "Dashboard, Plan & Billing: see your plan, what is included, upgrade, and download invoices." },
        { icon: "Plug", title: "WhatsApp, Tally, biometrics", text: "Dashboard, Integrations: connect your WhatsApp Business number, TallyPrime and attendance devices." },
      ],
    },
    sections: [
      {
        h: "Still stuck?",
        icon: "Headphones",
        p: ["Ask Eklavya from the chat button on any page at any hour. If it cannot solve it, it creates a ticket for our team with an EK reference number. You can also reach us on WhatsApp or at support@dronaiq.in."],
      },
    ],
    cta: { label: "Visit Support", href: "/support" },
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
    eyebrow: "Who we are",
    tagline: "DronaIQ is the School Operating System for Indian K-12 schools: a school website, an admin console, four role portals and a careful AI layer, built on one secure foundation and made in Lucknow.",
    facts: [
      { value: "29", label: "Modules on one foundation" },
      { value: "4", label: "Role portals: principal, teacher, parent, student" },
      { value: "India", label: "School records stored in Mumbai" },
      { value: "2", label: "Languages: English and Hindi" },
    ],
    highlights: {
      title: "What we believe a school deserves",
      intro: "Indian schools run on goodwill and paperwork. Teachers fill the same register three times, fee counters reconcile by hand, and the website is a PDF from three years ago. We built DronaIQ to give that time back.",
      items: [
        { icon: "Layers", title: "One system, not ten", text: "Website, admissions, attendance, exams, fees, accounting, HR and campus operations share one record of every student, so nothing is typed twice." },
        { icon: "Users", title: "A workspace for every role", text: "Principals see exceptions, teachers see today's classes, parents see their own child, and office staff see the work in front of them." },
        { icon: "ShieldCheck", title: "Children's data, protected", text: "Each school's records are isolated, consent is recorded, and AI never sees a child's name." },
        { icon: "Languages", title: "Made for India", text: "CBSE Appendix IX, DPDP consent, UPI fees, TallyPrime, WhatsApp and Hindi are built in, not bolted on." },
      ],
    },
    sections: [
      {
        h: "Why DronaIQ exists",
        icon: "Lightbulb",
        p: [
          "The name joins Drona, the guru of the Mahabharata who taught by knowing each student, with IQ, the intelligence modern tools can add. A good school has always known its students one by one. DronaIQ helps a school of 2,000 do the same, by putting every record, signal and message in one place.",
          "We started with the problems principals described to us: inspection-season panic over disclosure documents, fee dues discovered too late, parents calling the office for things the school already knows, and staff spending evenings on spreadsheets.",
        ],
        bullets: ["Less typing, more teaching", "Fewer surprises for leaders", "Clear answers for parents", "Records an inspector can trust"],
      },
      {
        h: "What is live today, and what is next",
        icon: "BadgeCheck",
        p: [
          "Everything on dronaiq.in marked Available works for schools today: the website, admissions, the four portals, academics and report cards, fees with UPI, accounting, HR and payroll, campus operations, the school AI and early warnings.",
          "What is still being built, such as live bus boarding alerts, is clearly marked Planned or In development. We would rather under-promise and deliver than sell a slide.",
        ],
      },
      {
        h: "Built in India, for Indian schools",
        icon: "MapPin",
        p: [
          "DronaIQ is designed and supported from Lucknow, Uttar Pradesh. School records are stored in India, our team speaks English and Hindi, and our support hours follow the Indian school day.",
        ],
      },
    ],
    flow: {
      title: "From sign-up to a running school",
      intro: "Most schools are live within days, not months.",
      steps: [
        { icon: "Rocket", title: "Start free", text: "Create your school in minutes, with a website on your own address." },
        { icon: "FileSpreadsheet", title: "Bring your data", text: "Import students, parents and staff from your existing sheets." },
        { icon: "Users", title: "Invite your people", text: "Each teacher and parent gets a personal sign-in link." },
        { icon: "Gauge", title: "Run the school", text: "Attendance, fees, exams and messages flow through one system." },
      ],
    },
    faqs: [
      { q: "Who is DronaIQ for?", a: "Indian K-12 schools of any board (CBSE, ICSE, State, IB), from a single campus of a few hundred students to multi-campus trusts." },
      { q: "Where is my school's data kept?", a: "In a database in Mumbai, India, with each school's records isolated from every other school. See our Privacy Policy for the full detail." },
      { q: "Can we start small?", a: "Yes. Many schools start with the website and admissions, then switch on the ERP and AI when they are ready. Everything you set up carries forward." },
    ],
    cta: { label: "Start free trial", href: "/signup" },
  },
  {
    slug: "why-dronaiq",
    name: "Why DronaIQ",
    icon: "Sparkles",
    eyebrow: "The difference",
    tagline: "Most school software records what happened. DronaIQ also tells you what needs attention today, keeps you inspection-ready, and gives every parent a clear answer.",
    facts: [
      { value: "1", label: "Record of every student, shared by every module" },
      { value: "7", label: "Risk areas scanned every morning" },
      { value: "60/30/7", label: "Day reminders before a certificate expires" },
      { value: "0", label: "Children's names sent to AI" },
    ],
    highlights: {
      title: "Six reasons schools choose DronaIQ",
      items: [
        { icon: "Radar", title: "Early warnings, not surprises", text: "Every morning DronaIQ scans attendance, fees, documents, transport and compliance, and shows the principal only what needs action." },
        { icon: "FileCheck", title: "Always inspection-ready", text: "CBSE Appendix IX disclosure stays current on your website, with reminders before any certificate expires." },
        { icon: "IndianRupee", title: "Fees that collect themselves", text: "UPI QR and AutoPay, reminders on WhatsApp, and receipts that flow straight into TallyPrime." },
        { icon: "Bot", title: "AI you can trust", text: "Answers come only from your school's approved documents, in English or Hindi, and a person approves anything that goes out." },
        { icon: "Users", title: "Four portals, one truth", text: "Principal, teacher, parent and student each see exactly their part of the same live record." },
        { icon: "Globe", title: "A website that sells your school", text: "Five premium themes, an admissions pipeline and Hindi pages, with no web agency needed." },
      ],
    },
    sections: [
      {
        h: "Built around the principal's day",
        icon: "Target",
        p: [
          "A principal does not need fifty reports. They need to know which class missed attendance, which fees are overdue, which certificate expires this month and which parent is waiting for a reply. DronaIQ's Command Centre and the five-line daily Pulse show exactly that.",
        ],
        bullets: ["Exception-only dashboard", "Daily digest in five lines", "Ask questions in plain words", "Approve, don't chase"],
      },
      {
        h: "Honest by design",
        icon: "Eye",
        p: [
          "When a department has not entered its data, DronaIQ says so instead of showing a reassuring green. Features still being built are labelled Planned. Prices are published. We think schools deserve software that tells the truth.",
        ],
      },
      {
        h: "Priced for Indian schools",
        icon: "Receipt",
        p: [
          "One annual price per school, by size, with everything in a plan included. No per-module surprises, no lock-in: your data is yours to export at any time.",
        ],
      },
    ],
    faqs: [
      { q: "How is DronaIQ different from a typical school ERP?", a: "A typical ERP stores records. DronaIQ connects them into one record per student, adds a public website and four role portals, and uses that single record to warn leaders early and answer parents accurately." },
      { q: "Do we need an IT team?", a: "No. DronaIQ runs in the browser. Our team and Eklavya, our support assistant, help with setup, and Turnkey launch is available if you want us to do it with you." },
    ],
    cta: { label: "See the plans", href: "/pricing" },
  },
  {
    slug: "our-approach",
    name: "Our Approach",
    icon: "Layers",
    eyebrow: "How we work",
    tagline: "We ship what works, keep school records honest, respect a teacher's time, and move at the pace a school can adopt.",
    highlights: {
      title: "Four principles behind every feature",
      items: [
        { icon: "Clock", title: "Respect people's time", text: "If a teacher has to enter something twice, we have failed. Every screen is designed around the fewest taps for the most common task." },
        { icon: "Eye", title: "Tell the truth", text: "Missing data is shown as missing. Planned features are labelled Planned. Figures always show where they came from." },
        { icon: "ShieldCheck", title: "Protect children first", text: "Privacy and consent are part of the design, not an afterthought: isolated records, consent checks and audit logs." },
        { icon: "HeartHandshake", title: "Adopt at your pace", text: "Start with the website or fees, then add the ERP and AI when your team is ready. Nothing needs to be redone." },
      ],
    },
    sections: [
      {
        h: "Start focused, grow campus-wide",
        icon: "Route",
        p: [
          "Some schools begin with the website and admissions before the new session. Others start with fees and accounts, or move the whole campus at once. Every module shares the same student record, so whatever you start with becomes the foundation for the rest.",
        ],
        bullets: ["Website and admissions first", "Fees and TallyPrime next", "Academics and portals", "AI and early warnings"],
      },
      {
        h: "AI that assists, people who decide",
        icon: "Bot",
        p: [
          "AI in DronaIQ drafts, summarises and answers questions from your school's own approved documents. It never sends a message, changes a mark or approves a refund on its own. A person always decides.",
        ],
      },
      {
        h: "Built with schools, not just for them",
        icon: "Users",
        p: [
          "Features start from conversations with principals, accountants and teachers, are tested in a real school's day, and are released only when they work on an ordinary phone on an ordinary connection.",
        ],
      },
    ],
    flow: {
      title: "How a new capability reaches your school",
      steps: [
        { icon: "MessageCircle", title: "Listen", text: "Schools tell us what slows them down." },
        { icon: "Lightbulb", title: "Design", text: "We design the simplest way to do it." },
        { icon: "ClipboardCheck", title: "Prove", text: "Tested with real school data and real users." },
        { icon: "Rocket", title: "Release", text: "Marked Available only when it works." },
      ],
    },
    cta: { label: "Take the product tour", href: "/resources/product-tour" },
  },
  {
    slug: "security",
    name: "Security & Privacy",
    icon: "ShieldCheck",
    eyebrow: "Trust",
    tagline: "How DronaIQ keeps every school's records separate, protects children's data, and stays accountable for every sensitive change.",
    facts: [
      { value: "India", label: "School records stored in Mumbai" },
      { value: "Per school", label: "Isolation enforced by the database" },
      { value: "HTTPS", label: "Encryption in transit, everywhere" },
      { value: "Audit", label: "Log of every sensitive change" },
    ],
    highlights: {
      title: "Layers of protection",
      intro: "Security is not one feature. It is a set of habits applied to every request, every record and every person on our team.",
      items: [
        { icon: "Database", title: "Isolated schools", text: "Database rules check the school and the person's role on every single request. One school can never see another school's records." },
        { icon: "KeyRound", title: "Strong sign-in", text: "Email verification, Google sign-in, rate limits on sign-in attempts, and one-time invitation links that expire." },
        { icon: "FileLock2", title: "Encrypted secrets", text: "WhatsApp tokens and integration keys are encrypted with keys kept outside the database." },
        { icon: "Fingerprint", title: "Accountable changes", text: "Refunds, payroll, deletions and consent changes are recorded in an audit log that cannot be edited." },
        { icon: "Bot", title: "Private AI", text: "Names, phone numbers and other identifiers are removed before any school record reaches an AI model, and records are never used for training." },
        { icon: "Lock", title: "Least access", text: "Parents see only their own children, students only themselves, and our team only what is needed to help a school." },
      ],
    },
    sections: [
      {
        h: "Built for the DPDP Act",
        icon: "Scale",
        p: [
          "India's Digital Personal Data Protection Act, 2023 asks schools to collect only what they need, get verifiable parental consent for children, and let people see, correct and erase their data. DronaIQ gives schools the tools to do this: a consent ledger, guardian consent checks before photos go public, and export and erasure on request.",
        ],
        bullets: ["Verifiable parental consent ledger", "Photo consent before publishing", "Access and erasure requests", "Breach response process"],
      },
      {
        h: "Honest about certifications",
        icon: "BadgeCheck",
        p: [
          "We do not claim security certifications we have not been independently audited for. Our database and hosting providers maintain their own certifications; when DronaIQ completes an independent audit, we will publish it here.",
        ],
      },
      {
        h: "Report a concern",
        icon: "Headphones",
        p: [
          "If you believe you have found a security issue, or have a concern about how a school's data is handled, write to support@dronaiq.in with the subject Security. Child-safety and data-breach reports are handled immediately, at any hour.",
        ],
      },
    ],
    faqs: [
      { q: "Can another school see our data?", a: "No. Every request is checked by database rules for the school and the person's role, so one school's records cannot be read by any other school." },
      { q: "Does AI see students' names?", a: "No. Personal identifiers are removed before school records are sent to an AI model, and school records are never used to train models." },
      { q: "What happens to our data if we leave?", a: "You can export it at any time. After a subscription ends we keep it for 90 days for export, then delete it, as set out in our Terms of Service." },
    ],
    cta: { label: "Read the Privacy Policy", href: "/legal/privacy-policy" },
  },
  {
    slug: "partners",
    name: "Partners",
    icon: "Handshake",
    eyebrow: "Grow with us",
    tagline: "Implementation partners, Tally consultants and school IT teams across India help schools move to DronaIQ. Join them.",
    highlights: {
      title: "Ways to partner",
      items: [
        { icon: "Wrench", title: "Implementation partners", text: "Help schools in your region import their records, train staff and go live, with our onboarding playbook and support behind you." },
        { icon: "Calculator", title: "TallyPrime consultants", text: "Connect a school's fee receipts to TallyPrime and keep their books in order with the DronaIQ connector." },
        { icon: "Network", title: "School IT providers", text: "Set up biometric attendance devices, GPS and networks that feed straight into DronaIQ." },
        { icon: "Users", title: "Referral partners", text: "Introduce schools you already work with, and be rewarded when they join." },
      ],
    },
    sections: [
      {
        h: "What partners get",
        icon: "Award",
        p: ["A direct line to our product team, early access to new modules, training for your staff, co-branded material for school meetings and a fair share of the value you bring."],
        bullets: ["Partner training and certification", "Priority technical support", "Demo school for your pitches", "Referral rewards"],
      },
    ],
    flow: {
      title: "Becoming a partner",
      steps: [
        { icon: "Mail", title: "Write to us", text: "Tell us about your work and the schools you serve." },
        { icon: "MessageCircle", title: "Talk it through", text: "A call to understand your region and strengths." },
        { icon: "GraduationCap", title: "Get trained", text: "Hands-on training on the demo school." },
        { icon: "Handshake", title: "Start together", text: "Your first school, with our team alongside." },
      ],
    },
    cta: { label: "Contact us", href: "/company/contact" },
  },
  {
    slug: "contact",
    name: "Contact",
    icon: "Phone",
    eyebrow: "Talk to us",
    tagline: "Book a walkthrough for your school in English or Hindi, ask about plans, or get help. We reply within one working day.",
    embed: "form",
    highlights: {
      title: "The fastest way to reach us",
      items: [
        { icon: "MessageCircle", title: "WhatsApp", text: "Message our team during working hours for quick questions and walkthrough bookings." },
        { icon: "Mail", title: "Email", text: "support@dronaiq.in for detailed questions, quotes and invoices." },
        { icon: "Bot", title: "Eklavya", text: "Our AI assistant answers at any hour from the chat button on every page." },
        { icon: "MapPin", title: "Where we are", text: "Lucknow, Uttar Pradesh, India. Walkthroughs are online, anywhere in India." },
      ],
    },
    sections: [
      {
        h: "A walkthrough built around your school",
        icon: "MonitorPlay",
        p: ["Share your school's size, board and what you want to improve. In 30 minutes we show the website, the principal's Command Centre, fees and the portals using a demo school like yours, and answer every question."],
        bullets: ["30 minutes, online", "English or Hindi", "Your board and size", "No obligation"],
      },
    ],
    cta: { label: "Open the demo school", href: "/demo/school" },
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
    eyebrow: "Our philosophy",
    tagline: "More than three thousand years of teaching and learning, from the gurukul to today's classroom, and what it still teaches us about running a good school.",
    facts: [
      { value: "3,000+", label: "years of a living tradition of learning" },
      { value: "700+", label: "years Nalanda taught scholars from across Asia" },
      { value: "628 CE", label: "Brahmagupta sets out rules for zero" },
      { value: "2016", label: "Nalanda named a UNESCO World Heritage Site" },
    ],
    sections: [
      {
        h: "Learning as a way of life",
        icon: "BookOpen",
        p: [
          "In the gurukul, a student lived with the teacher's family. Lessons did not stop when the recitation ended: tending the fire, caring for the cattle and talking at the evening meal were all part of learning.",
          "The aim was never only to pass on facts. It was to shape a person who could think clearly, act rightly and serve others. Knowledge and character were taught together, because one without the other was thought incomplete.",
        ],
        bullets: ["Learning by listening, repeating and questioning", "Character taught alongside knowledge", "The teacher as a guide, not only a lecturer", "Knowledge as a gift that grows when it is shared"],
      },
      {
        h: "Universities the world travelled to",
        icon: "Landmark",
        p: [
          "Long before universities appeared in Europe, India had great centres of higher learning. Students crossed mountains and seas to reach them, and travellers wrote that newcomers were questioned by scholars at the gate before they could enter.",
          "These were full campuses, with lecture halls, hostels, libraries and endowments, and teachers who were famous across Asia. They studied grammar, logic, medicine, mathematics, astronomy, philosophy and the arts.",
        ],
        bullets: ["Takshashila, in the north-west", "Nalanda, in today's Bihar", "Vikramashila, founded by the Pala kings", "Valabhi, in today's Gujarat"],
      },
      {
        h: "Ideas that changed the world",
        icon: "Lightbulb",
        p: [
          "Indian scholars gave the world the decimal place-value system and rules for working with zero. Aryabhata calculated with remarkable accuracy, Panini described a whole language in rules, and the Sushruta Samhita set out surgical methods centuries ahead of their time.",
          "Every one of these came from a culture that valued careful observation, honest record-keeping and patient teaching from one generation to the next.",
        ],
        bullets: ["Place value and zero", "Aryabhata's astronomy", "Panini's grammar", "Charaka and Sushruta in medicine"],
      },
      {
        h: "A tradition that keeps renewing itself",
        icon: "Sunrise",
        p: [
          "The tradition never stood still. Savitribai and Jyotirao Phule opened schools for girls when society said no. Rabindranath Tagore took classrooms outdoors. The National Education Policy 2020 asks schools to teach the whole child, in the languages children speak at home where possible.",
          "Each renewal kept the core: a caring teacher, a curious student, and learning that builds character as well as skill.",
        ],
        bullets: ["Education for every girl and boy", "Learning that follows curiosity", "Teaching in the mother tongue", "Holistic, experiential learning"],
      },
      {
        h: "Why it shapes DronaIQ",
        icon: "Sparkles",
        p: [
          "We believe a well-run school still looks like the gurukul at its best: the teacher's time is protected, every child is known, families are kept close, and the records are true.",
          "So we build software that stays quiet and takes work away. Registers, fee receipts, report cards and disclosures run themselves, and the people in the school get back to what matters: teaching and learning.",
        ],
      },
    ],
    flow: {
      title: "The four quarters of learning",
      intro: "A traditional verse says a student learns a quarter from the teacher, a quarter alone, a quarter from classmates and a quarter with time. DronaIQ supports all four.",
      steps: [
        { icon: "UserCheck", title: "From the teacher", text: "The Teacher Workspace keeps lessons, homework and marks in one calm place." },
        { icon: "Lightbulb", title: "By one's own effort", text: "Students see their own homework, results and progress, and can ask the School AI." },
        { icon: "Users", title: "From classmates", text: "Houses, clubs and co-curricular life are part of the record, not an afterthought." },
        { icon: "Clock", title: "With time", text: "Progress is kept term after term, so growth over years is visible." },
      ],
    },
    faqs: [
      { q: "Is DronaIQ a religious product?", a: "No. DronaIQ draws on India's educational heritage as culture and history. The verses on our site are shown with their traditional sources, and the platform works for every school, of any board and any faith." },
      { q: "Do schools have to use a heritage design?", a: "No. Your school website can use any of our themes, from heritage styles like Gurukul Amber to modern ones like Linear Teal, and your content stays the same when you switch." },
      { q: "Where does the name DronaIQ come from?", a: "It honours Dronacharya, the great teacher of the Mahabharata. Our AI assistant is named Eklavya, after the student who learned through devotion and practice." },
    ],
    cta: { label: "Explore the platform", href: "/platform" },
  },
  {
    slug: "guru-shishya-tradition",
    name: "The Guru-Shishya Tradition",
    icon: "Users",
    eyebrow: "Our philosophy",
    tagline: "The teacher at the centre, the student at heart. An ancient bond between teacher and learner, and why every DronaIQ screen is built to protect it.",
    facts: [
      { value: "Guru", label: "the one who removes darkness" },
      { value: "Shishya", label: "the one who is ready to learn" },
      { value: "Parampara", label: "knowledge passed on, unbroken" },
      { value: "Saha", label: "teacher and student, together" },
    ],
    sections: [
      {
        h: "What the word guru means",
        icon: "Lightbulb",
        p: [
          "In the traditional meaning, 'gu' is darkness and 'ru' is what removes it. A guru is not simply someone who knows more. A guru is someone who leads another person out of confusion and into understanding.",
          "That is why Indian families still touch a teacher's feet, and why Guru Purnima is celebrated across the country. The respect is for the work of lighting another mind.",
        ],
        bullets: ["A guide, not only an instructor", "Respect earned through care", "Teaching by example", "Responsibility for the whole student"],
      },
      {
        h: "A bond that runs both ways",
        icon: "HeartHandshake",
        p: [
          "The Bhagavad Gita says a student learns through humility, sincere questions and service. The teacher, in turn, gives time, patience and honest correction. Neither side works alone.",
          "Before a lesson, teacher and student traditionally recite the Saha Navavatu together, asking that both be protected, both be nourished and both work with energy. It is a promise of partnership.",
        ],
        bullets: ["The student brings humility and questions", "The teacher brings patience and example", "Both are responsible for learning", "Correction is given with care"],
      },
      {
        h: "Teachers and students India remembers",
        icon: "Users",
        p: [
          "Dronacharya taught the princes of Hastinapura, and Arjuna became the finest archer of his age through his teacher's discipline. Eklavya, turned away, learned by practising every day before a clay image of Drona. His story is about devotion, and also a reminder that no willing student should be shut out.",
          "Sandipani taught Krishna and Sudama side by side, prince and poor boy as equals. Chanakya shaped Chandragupta into an emperor. Ramakrishna's teaching gave the world Swami Vivekananda.",
        ],
        bullets: ["Drona and Arjuna", "Eklavya, the self-taught archer", "Sandipani with Krishna and Sudama", "Chanakya and Chandragupta"],
      },
      {
        h: "What takes teachers away from students today",
        icon: "Clock",
        p: [
          "Ask any teacher where the day goes. Much of it is spent away from students: filling attendance registers, collating marks, writing report cards, answering parents' calls about fees and notices, and preparing the same circular twice.",
          "None of this is teaching, and all of it can be lighter. Every hour spent on paperwork is an hour taken from the Guru-Shishya bond.",
        ],
        bullets: ["Attendance registers and roll-call", "Marks collation and report cards", "Parents' calls about fees and notices", "Circulars, forms and approvals"],
      },
      {
        h: "How DronaIQ gives the time back",
        icon: "Sparkles",
        p: [
          "The Teacher Workspace opens on today's classes. Roll-call takes seconds. Homework and marks are entered once, and report cards build themselves. Parents see attendance, fees and notices on their own phones, so fewer calls come in.",
          "The School AI drafts circulars and replies in English or Hindi, and a person approves them before anything is sent. The teacher stays in charge; the busywork does not.",
        ],
      },
    ],
    flow: {
      title: "A teacher's day with DronaIQ",
      intro: "From the first bell to the last report card, the busywork moves out of the way.",
      steps: [
        { icon: "CalendarCheck", title: "Morning roll-call", text: "Mark the class present in seconds; parents can see it the same day." },
        { icon: "BookOpen", title: "Teach", text: "Today's timetable and sections are on one screen, nothing else." },
        { icon: "ClipboardCheck", title: "Homework and marks", text: "Enter them once; progress for each child updates on its own." },
        { icon: "MessageCircle", title: "Parents informed", text: "Notices and results reach families without extra calls." },
        { icon: "Award", title: "Report cards", text: "Published report cards and A4 printouts are ready at term end." },
      ],
    },
    faqs: [
      { q: "Will DronaIQ replace teachers?", a: "No. DronaIQ removes paperwork so teachers have more time with students. The School AI only drafts; a person reads and approves everything before it is sent." },
      { q: "Why is the AI assistant called Eklavya?", a: "Eklavya is remembered for learning through devotion and steady practice. Our assistant is there to help anyone learn how DronaIQ works, at any hour." },
      { q: "Does DronaIQ work for teachers who are not comfortable with computers?", a: "Yes. The Teacher Workspace shows only what a teacher needs today, works on a phone, and is available in English and Hindi. Our team trains staff during onboarding." },
    ],
    cta: { label: "See DronaIQ for teachers", href: "/solutions/teachers" },
  },
  {
    slug: "the-future-of-education",
    name: "The Future of Education",
    icon: "Sparkles",
    eyebrow: "Our philosophy",
    tagline: "Intelligence that serves the teacher, technology that stays quiet, and every child known by name. Our view of where Indian schools are going.",
    facts: [
      { value: "NEP 2020", label: "holistic, multilingual learning" },
      { value: "2", label: "languages today: English and Hindi" },
      { value: "AI drafts", label: "people decide" },
      { value: "India", label: "school records stored in Mumbai" },
    ],
    sections: [
      {
        h: "What will not change",
        icon: "HeartHandshake",
        p: [
          "Children learn best from people who care about them. No screen replaces a teacher who notices a quiet child, a coach who believes in a nervous runner, or a principal who knows every family by name.",
          "The future of education is not less human. It is a school where people have more time for each other, because the paperwork no longer needs them.",
        ],
        bullets: ["The teacher-student relationship", "Values taught alongside skills", "Families as partners", "Schools as communities"],
      },
      {
        h: "What is changing fast",
        icon: "Zap",
        p: [
          "Almost every parent now carries a smartphone. UPI made school payments instant. AI can now read and write in Indian languages. And regulators ask more of schools, from CBSE's public disclosure rules to the Digital Personal Data Protection Act, 2023.",
          "Schools that still run on paper registers and scattered spreadsheets feel this pressure every day. The ones that connect their records feel it far less.",
        ],
        bullets: ["Parents expect answers on their phones", "Instant digital payments", "AI in Indian languages", "Stricter disclosure and privacy rules"],
      },
      {
        h: "Our principles for AI in schools",
        icon: "Brain",
        p: [
          "AI in a school must earn trust. DronaIQ's School AI answers only from the school's own records and approved circulars, and says when it does not know. Anything it writes waits for a person's approval.",
          "Names and other identifiers are removed before a record reaches any AI model, and school data is never used to train one.",
        ],
        bullets: ["Grounded in your school's own records", "Says 'I don't know' rather than guess", "Drafts wait for human approval", "Never trained on children's data"],
      },
      {
        h: "Connected campuses",
        icon: "Network",
        p: [
          "In the school of the near future, the website, admissions desk, fee counter, classroom, staff room and parent's phone all share one set of records. Nothing is typed twice, and nothing falls between the cracks.",
          "Leaders see what needs attention before the day begins: a class with low attendance, a certificate about to expire, an enquiry no one has called back. That is the idea behind the Principal's 9 AM Pulse.",
        ],
        bullets: ["One set of records for the whole school", "Early warnings, not late surprises", "Public disclosure kept current", "Accounts that always reconcile"],
      },
      {
        h: "Every child known by name",
        icon: "Users",
        p: [
          "Good data is not about watching children. It is about noticing them. When attendance, homework and marks for each child sit together, a teacher can see the moment a child starts slipping and step in early, kindly.",
          "That is the oldest promise of the Guru-Shishya tradition, made easier for a school of a thousand children.",
        ],
        bullets: ["Attendance, homework and marks together", "Patterns noticed early", "Conversations, not punishments", "Parents kept in the loop"],
      },
    ],
    flow: {
      title: "How we decide what to build next",
      intro: "We build with schools, not just for them. Every feature goes through the same four steps.",
      steps: [
        { icon: "Headphones", title: "Listen", text: "Principals, teachers, accountants and parents tell us where the day goes wrong." },
        { icon: "Lightbulb", title: "Design with teachers", text: "We sketch the simplest way to fix it, and test it with real school staff." },
        { icon: "ShieldCheck", title: "Build and check", text: "Every change is tested for accuracy, privacy and speed before release." },
        { icon: "BadgeCheck", title: "Ship honestly", text: "Each module carries a clear status: available, add-on, in development or planned." },
      ],
    },
    faqs: [
      { q: "Will AI replace teachers?", a: "No. In DronaIQ, AI drafts and people decide. It takes paperwork off teachers' desks so they can spend more time with students." },
      { q: "Is student data used to train AI?", a: "No. Names and identifiers are removed before a record reaches an AI model, and school data is never used to train one." },
      { q: "What is coming next in DronaIQ?", a: "Modules that are not ready yet are marked 'In development' or 'Planned' on the platform page, such as hostel management, multi-campus roll-up and online examinations. We do not promise dates we cannot keep." },
    ],
    cta: { label: "Take the product tour", href: "/resources/product-tour" },
  },
];
