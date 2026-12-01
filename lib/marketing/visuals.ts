/**
 * Product illustrations used on the marketing pages (public/photos/product). Every picture shows a DronaIQ screen with sample data.
 * Feature lists baked into the original posters were cropped out, so no picture promises a feature the platform does not have.
 * Live bus tracking, RFID and smart-board pictures are deliberately not used: those are upcoming or not part of DronaIQ.
 */
export interface Visual { src: string; alt: string; width: number; height: number }

const v = (file: string, alt: string, width = 1200, height = 932): Visual => ({ src: `/photos/product/${file}.webp`, alt, width, height });

export const VISUALS = {
  commandCentre: v("principal-command-centre", "The DronaIQ Principal Command Centre on a desktop screen, with attendance, fee and academic progress at a glance", 1400, 933),
  dashboard: v("school-dashboard", "The DronaIQ school dashboard on a desktop screen, with students, staff, attendance and fee collection for the day", 1400, 933),
  parentApp: v("parent-app", "The DronaIQ parent portal on a phone, with attendance, fees, homework and notices for one child", 1000, 1094),
  parentTrio: v("parent-app-trio", "Three phones showing the DronaIQ parent portal: attendance calendar, the child's home screen and fee payments", 1400, 933),
  studentApp: v("student-app", "A student holding books beside the DronaIQ student app, with classes, homework, results and attendance", 1400, 933),
  fees: v("fee-payments", "A parent and child paying school fees by UPI in DronaIQ, with the fee dashboard on a laptop behind them"),
  admissions: v("admissions-crm", "The DronaIQ admissions dashboard with the enquiry funnel, applications and the admission portal on a phone"),
  exams: v("exams", "The DronaIQ examination dashboard with class-wise results and a student report card on a phone"),
  hr: v("hr-payroll", "The DronaIQ HR and payroll dashboard with staff attendance, leave and monthly payroll"),
  analytics: v("analytics", "The DronaIQ analytics dashboard with performance trends, class performance and key insights"),
  library: v("library", "The DronaIQ library dashboard with books issued and overdue, and a librarian issuing a book"),
  ai: v("ai-assistant", "The DronaIQ AI assistant answering a teacher, with shortcuts for lesson plans, question papers and notices"),
} satisfies Record<string, Visual>;

export type VisualKey = keyof typeof VISUALS;

/** The picture shown on each platform module page. Modules without a fitting picture show none. */
export const MODULE_VISUAL: Record<string, VisualKey> = {
  "principal-command-centre": "commandCentre",
  "ops-intelligence": "commandCentre",
  "reports-and-mis": "analytics",
  "role-portals": "parentTrio",
  "student-management": "dashboard",
  "attendance-management": "dashboard",
  "academic-management": "dashboard",
  "homework-and-academic-intel": "studentApp",
  "assessment-management": "exams",
  "report-cards": "exams",
  "fee-management": "fees",
  "accounting-and-procurement": "fees",
  "admission-management": "admissions",
  "hr-and-payroll": "hr",
  "library-management": "library",
  "school-ai-companion": "ai",
  "institutional-ai": "ai",
};

/** The picture shown on each role (solutions) page. */
export const SOLUTION_VISUAL: Record<string, VisualKey> = {
  principals: "commandCentre",
  administrators: "dashboard",
  teachers: "ai",
  "accounts-teams": "fees",
  parents: "parentApp",
  students: "studentApp",
  "school-trusts": "analytics",
};

export const moduleVisual = (slug: string) => (MODULE_VISUAL[slug] ? VISUALS[MODULE_VISUAL[slug]] : undefined);
export const solutionVisual = (slug: string) => (SOLUTION_VISUAL[slug] ? VISUALS[SOLUTION_VISUAL[slug]] : undefined);
