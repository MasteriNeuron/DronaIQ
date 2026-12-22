import { z, type ZodType } from "zod";
import { ApiError } from "@/lib/api/errors";
import { can, type Permission } from "@/lib/auth/rbac";
import { call, type Rpc } from "@/lib/db/rpc";
import { istDate } from "../attendance/service";
import { retrieveKnowledge } from "./knowledge";
import type { AiContext, AiRole, Citation, Language, ProposalType, Row } from "./types";

export type ToolMode = "read" | "propose";
export type ToolSensitivity = "public" | "internal" | "personal" | "financial";

type L = Language;
const OFFICE: AiRole[] = ["super_admin", "principal", "admin_staff"];
const ALL_AUTH: AiRole[] = ["super_admin", "trustee", "principal", "admin_staff", "accountant", "teacher", "parent", "student"];

/** The real domain services a tool may call. Every tool is a thin, typed seam over one of these; none computes money or runs SQL. */
export interface ToolDeps {
  db: Rpc;
  now: () => Date;
  mis: { attendanceSummary(tenantId: string, q: unknown): Promise<{ data: Row }>; financialSummary(tenantId: string, q: unknown): Promise<{ data: Row }>; admissionsFunnel(tenantId: string, q: unknown): Promise<{ data: Row }> };
  portals: { open(c: { tenantId: string; userId: string; role: never }, portal: "principal" | "teacher" | "parent" | "student"): Promise<Row> };
  finance: { receivables(c: never, q: unknown): Promise<{ data: Row }> };
  intel: { insights(c: never, q: unknown): Promise<Row> };
  leave: { listRequests(a: never, f: Record<string, unknown>): Promise<unknown> };
  inventory: { listLowStock(v: { tenantId: string; userId: string }): Promise<unknown> };
  gate: { listActiveVisitors(a: never, maxHours?: number): Promise<unknown> };
  library: { listLoans(a: never, f: Record<string, unknown>): Promise<unknown> };
  messaging: { list(c: never, page: { limit: number; offset: number }): Promise<unknown> };
  timetable: { suggestSubstitutions(tenantId: string, input: unknown): Promise<unknown> };
  ops: { summary(a: never): Promise<Row> };
}

export interface ToolEnv {
  ctx: AiContext;
  deps: ToolDeps;
  signal: AbortSignal;
  /** Optional polish of a drafted text by the model gateway; the template is used as-is when it is absent or fails. */
  polish?: (text: string, kind: "circular" | "parent_reply") => Promise<string>;
}

export interface ProposalDraft { proposal_type: ProposalType; title: string; body: string; payload: Row }

export interface ToolDef<I = unknown, O = unknown> {
  id: string;
  title: string;
  description: string;
  input: ZodType<I>;
  output: ZodType<O>;
  requiredPermissions: readonly Permission[];
  allowedRoles: readonly AiRole[];
  mode: ToolMode;
  sensitivity: ToolSensitivity;
  timeoutMs: number;
  /** Resource-level rule, run after validation: which student, section or record this caller may name. Throws 403. */
  guard?(input: I, ctx: AiContext): void;
  run(input: I, env: ToolEnv): Promise<O>;
  /** Plain-language statement of the result, composed from the figures; the model never restates numbers. */
  summarise(output: O, lang: L): string;
  citations?(output: O): Citation[];
}

// A registry holds tools with different input and output types; every tool still validates its own input and output at run time.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type AnyTool = ToolDef<any, any>;

export interface ToolInvocation { tool_id: string; ok: true; output: unknown; summary: string; citations: Citation[]; as_of: string; mode: ToolMode }

const rec = z.record(z.string(), z.unknown());
const listOut = z.object({ count: z.number().int().min(0), items: z.array(rec).max(25) });
const SENSITIVE_KEY = /phone|mobile|email|aadhaar|aadhar|pan_?no|address|dob|birth|password|token|secret|bank|ifsc|account_no/i;
const minimise = (r: unknown): Row => Object.fromEntries(Object.entries((r ?? {}) as Row).filter(([k, v]) => !SENSITIVE_KEY.test(k) && (v === null || ["string", "number", "boolean"].includes(typeof v))));
function asList(v: unknown): z.infer<typeof listOut> {
  const arr = Array.isArray(v) ? v : Array.isArray((v as { items?: unknown })?.items) ? (v as { items: unknown[] }).items : [];
  return { count: arr.length, items: arr.slice(0, 25).map(minimise) };
}
const num = (v: unknown) => (typeof v === "number" ? v : Number(v ?? 0) || 0);
const rupees = (paise: unknown) => `₹${(num(paise) / 100).toLocaleString("en-IN", { maximumFractionDigits: 0 })}`;
const t = (lang: L, en: string, hi: string) => (lang === "hi" ? hi : en);
const staffActor = (c: AiContext) => ({ tenantId: c.tenantId, userId: c.userId as string, role: c.role as never });
const pctCell = (v: unknown) => (v === null || v === undefined ? "n/a" : `${num(v)}%`);

function describeObject(o: Row, lang: L): string {
  const parts = Object.entries(o).slice(0, 8).map(([k, v]) => (Array.isArray(v) ? `${k.replace(/_/g, " ")}: ${v.length}` : typeof v === "number" ? `${k.replace(/_/g, " ")}: ${v}` : null)).filter(Boolean);
  return parts.length ? parts.join("; ") : t(lang, "No open items.", "कोई लंबित आइटम नहीं।");
}

const src = (id: string, title: string, excerpt: string, at: string): Citation => ({ source_type: "school_service", source_id: id, title, excerpt, as_of: at });

export function buildTools(): AnyTool[] {
  const tools: AnyTool[] = [];
  const add = <I, O>(d: ToolDef<I, O>) => { tools.push(d as AnyTool); };

  add({
    id: "knowledge.search", title: "School knowledge search", description: "Hybrid search over the school's published documents and circulars the caller is allowed to read.",
    input: z.object({ query: z.string().trim().min(2).max(500) }).strict(),
    output: z.object({ snippets: z.array(z.object({ doc_id: z.string(), title: z.string(), text: z.string() })), citations: z.array(rec), injection_flagged: z.boolean() }),
    requiredPermissions: [], allowedRoles: ["public", ...ALL_AUTH], mode: "read", sensitivity: "public", timeoutMs: 8_000,
    run: async (i, e) => retrieveKnowledge(e.deps.db, e.ctx, i.query, { today: istDate(e.deps.now()) }) as never,
    summarise: (o, l) => (o.snippets.length ? t(l, `Found ${o.snippets.length} relevant school document passage(s).`, `${o.snippets.length} संबंधित विद्यालय दस्तावेज़ अंश मिले।`) : t(l, "No matching school document.", "कोई मेल खाता विद्यालय दस्तावेज़ नहीं मिला।")),
    citations: (o) => o.citations as unknown as Citation[],
  });

  add({
    id: "academic.attendance_today", title: "Attendance today", description: "School-wide attendance for today from the attendance records.",
    input: z.object({}).strict(), output: rec, requiredPermissions: ["mis:read"], allowedRoles: [...OFFICE, "trustee"], mode: "read", sensitivity: "internal", timeoutMs: 10_000,
    run: async (_i, e) => { const d = istDate(e.deps.now()); const r = await e.deps.mis.attendanceSummary(e.ctx.tenantId, { from: d, to: d }); return { date: d, ...r.data }; },
    summarise: (o, l) => t(l, `Attendance on ${o.date}: ${pctCell(o.school_attendance_pct)} school-wide; ${num(o.chronic_absentees)} chronic absentee(s).`, `${o.date} की उपस्थिति: पूरे विद्यालय में ${pctCell(o.school_attendance_pct)}; ${num(o.chronic_absentees)} नियमित अनुपस्थित।`),
    citations: (o) => [src("mis_attendance_summary", "Attendance summary", `date ${o.date}`, String(o.date))],
  });

  add({
    id: "academic.low_attendance_sections", title: "Low-attendance classes", description: "Classes whose attendance in the period is below a threshold.",
    input: z.object({ threshold_pct: z.number().min(1).max(100).default(75), days: z.number().int().min(1).max(90).default(1) }).strict(),
    output: z.object({ threshold_pct: z.number(), from: z.string(), to: z.string(), classes: z.array(rec).max(60) }),
    requiredPermissions: ["mis:read"], allowedRoles: [...OFFICE, "trustee"], mode: "read", sensitivity: "internal", timeoutMs: 10_000,
    run: async (i, e) => {
      const to = istDate(e.deps.now()), from = istDate(new Date(e.deps.now().getTime() - (i.days - 1) * 86_400_000));
      const r = await e.deps.mis.attendanceSummary(e.ctx.tenantId, { from, to });
      const by = ((r.data.by_class as Row[]) ?? []).filter((c) => c.attendance_pct !== null && num(c.attendance_pct) < i.threshold_pct).map((c) => ({ class: c.class, attendance_pct: num(c.attendance_pct) }));
      return { threshold_pct: i.threshold_pct, from, to, classes: by };
    },
    summarise: (o, l) => o.classes.length ? t(l, `${o.classes.length} class(es) below ${o.threshold_pct}%: ${o.classes.map((c: Row) => `${c.class} (${c.attendance_pct}%)`).join(", ")}.`, `${o.threshold_pct}% से कम उपस्थिति वाली ${o.classes.length} कक्षाएँ: ${o.classes.map((c: Row) => `${c.class} (${c.attendance_pct}%)`).join(", ")}।`) : t(l, `No class is below ${o.threshold_pct}% for ${o.from} to ${o.to}.`, `${o.from} से ${o.to} तक कोई कक्षा ${o.threshold_pct}% से कम नहीं है।`),
    citations: (o) => [src("mis_attendance_summary", "Attendance by class", `${o.from} to ${o.to}`, o.to)],
  });

  add({
    id: "academic.exam_publication_status", title: "Exam publication status", description: "Which exam terms are open, in marks entry, or published. Reports only; it publishes nothing.",
    input: z.object({}).strict(), output: z.object({ terms: z.array(rec).max(40) }),
    requiredPermissions: ["exams:read"], allowedRoles: [...OFFICE, "teacher"], mode: "read", sensitivity: "internal", timeoutMs: 8_000,
    run: async (_i, e) => ({ terms: (await call<Row[]>(e.deps.db, "ai_exam_publication_status", { p_tenant_id: e.ctx.tenantId, p_session_id: e.ctx.academicSessionId })).map(minimise) }),
    summarise: (o, l) => o.terms.length ? t(l, o.terms.map((x: Row) => `${x.name}: ${String(x.status).replace(/_/g, " ")}`).join("; ") + ".", o.terms.map((x: Row) => `${x.name}: ${String(x.status).replace(/_/g, " ")}`).join("; ") + "।") : t(l, "No exam terms are set up for this session.", "इस सत्र के लिए कोई परीक्षा सत्र नहीं बना है।"),
    citations: (o) => [src("exam_terms", "Exam terms", `${o.terms.length} term(s)`, "")],
  });

  add({
    id: "portal.principal_overview", title: "Principal overview", description: "Pending certificate and refund approvals, attendance pulse and recent applications.",
    input: z.object({}).strict(), output: rec, requiredPermissions: ["portal:read"], allowedRoles: OFFICE, mode: "read", sensitivity: "internal", timeoutMs: 10_000,
    run: async (_i, e) => e.deps.portals.open(staffActor(e.ctx), "principal"),
    summarise: (o, l) => {
      const cert = num((o.pending_certificate_approvals as Row | undefined)?.count), ref = num((o.pending_refund_approvals as Row | undefined)?.count);
      return t(l, `Pending approvals: ${cert} certificate(s), ${ref} refund(s).`, `लंबित स्वीकृतियाँ: ${cert} प्रमाणपत्र, ${ref} रिफंड।`);
    },
    citations: () => [src("portal_principal", "Principal dashboard", "pending approvals", "")],
  });
  add({
    id: "portal.teacher_overview", title: "Teacher overview", description: "The caller's own assigned sections, schedule and open work.",
    input: z.object({}).strict(), output: rec, requiredPermissions: ["portal:read"], allowedRoles: ["teacher"], mode: "read", sensitivity: "internal", timeoutMs: 10_000,
    run: async (_i, e) => e.deps.portals.open(staffActor(e.ctx), "teacher"),
    summarise: (o, l) => t(l, `Your dashboard: ${describeObject(o, l)}`, `आपका डैशबोर्ड: ${describeObject(o, l)}`),
    citations: () => [src("portal_teacher", "Teacher dashboard", "assigned sections", "")],
  });
  add({
    id: "portal.parent_overview", title: "Parent overview", description: "The caller's own linked children: attendance, homework, fees and notices.",
    input: z.object({ student_id: z.string().uuid().optional() }).strict(), output: rec, requiredPermissions: ["portal:read"], allowedRoles: ["parent"], mode: "read", sensitivity: "personal", timeoutMs: 10_000,
    guard: (i, c) => { if (i.student_id && !c.students.some((s) => s.id === i.student_id)) throw new ApiError(403, "forbidden"); },
    run: async (_i, e) => e.deps.portals.open(staffActor(e.ctx), "parent"),
    summarise: (o, l) => t(l, `Your children's dashboard: ${describeObject(o, l)}`, `आपके बच्चों का डैशबोर्ड: ${describeObject(o, l)}`),
    citations: () => [src("portal_parent", "Parent dashboard", "linked children only", "")],
  });
  add({
    id: "portal.student_overview", title: "Student overview", description: "The caller's own timetable, homework and results.",
    input: z.object({}).strict(), output: rec, requiredPermissions: ["portal:read"], allowedRoles: ["student"], mode: "read", sensitivity: "personal", timeoutMs: 10_000,
    run: async (_i, e) => e.deps.portals.open(staffActor(e.ctx), "student"),
    summarise: (o, l) => t(l, `Your dashboard: ${describeObject(o, l)}`, `आपका डैशबोर्ड: ${describeObject(o, l)}`),
    citations: () => [src("portal_student", "Student dashboard", "own records only", "")],
  });

  add({
    id: "admissions.funnel", title: "Admissions funnel", description: "Applications by stage and the conversion rate.",
    input: z.object({}).strict(), output: rec, requiredPermissions: ["mis:read"], allowedRoles: OFFICE, mode: "read", sensitivity: "internal", timeoutMs: 10_000,
    run: async (_i, e) => (await e.deps.mis.admissionsFunnel(e.ctx.tenantId, {})).data,
    summarise: (o, l) => t(l, `Admissions: ${num(o.total_applications)} application(s), conversion ${pctCell(o.conversion_rate_pct)}.`, `प्रवेश: ${num(o.total_applications)} आवेदन, रूपांतरण ${pctCell(o.conversion_rate_pct)}।`),
    citations: () => [src("mis_admissions_funnel", "Admissions funnel", "current session", "")],
  });

  add({
    id: "finance.fee_collection", title: "Fee collection", description: "Billed, collected and pending fees for the session from the ledger.",
    input: z.object({}).strict(), output: rec, requiredPermissions: ["finance:revenue_read"], allowedRoles: ["super_admin", "principal", "accountant"], mode: "read", sensitivity: "financial", timeoutMs: 12_000,
    run: async (_i, e) => (await e.deps.mis.financialSummary(e.ctx.tenantId, {})).data,
    summarise: (o, l) => t(l, `Fees: ${rupees(o.billed_paise)} billed, ${rupees(o.collected_paise)} collected, ${rupees(o.pending_paise)} pending.`, `शुल्क: ${rupees(o.billed_paise)} बिल, ${rupees(o.collected_paise)} वसूल, ${rupees(o.pending_paise)} बकाया।`),
    citations: () => [src("mis_financial_summary", "Financial summary", "current session", "")],
  });
  add({
    id: "finance.receivables", title: "Receivables", description: "Outstanding fees with ageing from the finance service.",
    input: z.object({}).strict(), output: rec, requiredPermissions: ["finance:revenue_read"], allowedRoles: ["super_admin", "principal", "accountant"], mode: "read", sensitivity: "financial", timeoutMs: 12_000,
    run: async (_i, e) => { const d = (await e.deps.finance.receivables(staffActor(e.ctx) as never, {})).data; return { as_of: d.as_of, total_pending_paise: d.total_pending_paise, aging: d.aging, held_back_from_reminders: d.held_back_from_reminders }; },
    summarise: (o, l) => t(l, `Receivables as of ${o.as_of}: ${rupees(o.total_pending_paise)} outstanding.`, `${o.as_of} तक बकाया: ${rupees(o.total_pending_paise)}।`),
    citations: (o) => [src("fin_receivables", "Receivables ageing", `as of ${o.as_of}`, String(o.as_of))],
  });
  add({
    id: "finance.cashflow_insights", title: "Finance insights", description: "Cash position, forecast shortfall, budget alerts and approvals waiting.",
    input: z.object({}).strict(), output: rec, requiredPermissions: ["finance:forecast_read"], allowedRoles: ["super_admin", "principal", "accountant"], mode: "read", sensitivity: "financial", timeoutMs: 15_000,
    run: async (_i, e) => { const d = await e.deps.intel.insights(staffActor(e.ctx) as never, {}); return { as_of: d.as_of, cash_paise: d.cash_paise, pending_approvals: d.pending_approvals, open_anomalies: d.open_anomalies, headlines: d.headlines }; },
    summarise: (o, l) => t(l, `Cash ${rupees(o.cash_paise)} as of ${o.as_of}. ${((o.headlines as string[]) ?? []).join(" ") || "No finance alerts."}`, `${o.as_of} तक नकद ${rupees(o.cash_paise)}। ${((o.headlines as string[]) ?? []).join(" ") || "कोई वित्त चेतावनी नहीं।"}`),
    citations: (o) => [src("fin_insights", "Finance insights", `as of ${o.as_of}`, String(o.as_of))],
  });

  add({
    id: "ops.pending_leave", title: "Pending leave", description: "Staff leave requests awaiting a decision.",
    input: z.object({}).strict(), output: listOut, requiredPermissions: ["hr:office"], allowedRoles: OFFICE, mode: "read", sensitivity: "internal", timeoutMs: 8_000,
    run: async (_i, e) => asList(await e.deps.leave.listRequests(staffActor(e.ctx) as never, { status: "pending" })),
    summarise: (o, l) => t(l, `${o.count} leave request(s) await a decision.`, `${o.count} अवकाश अनुरोध निर्णय की प्रतीक्षा में हैं।`),
    citations: (o) => [src("staff_leave_requests", "Leave requests", `${o.count} pending`, "")],
  });
  add({
    id: "ops.low_stock", title: "Low stock", description: "Inventory items at or below their reorder level.",
    input: z.object({}).strict(), output: listOut, requiredPermissions: ["campus_ops:read"], allowedRoles: [...OFFICE, "accountant"], mode: "read", sensitivity: "internal", timeoutMs: 8_000,
    run: async (_i, e) => asList(e.ctx.userId ? await e.deps.inventory.listLowStock({ tenantId: e.ctx.tenantId, userId: e.ctx.userId }) : []),
    summarise: (o, l) => t(l, `${o.count} inventory item(s) are low on stock.`, `${o.count} सामग्री का स्टॉक कम है।`),
    citations: (o) => [src("inventory_items", "Low stock", `${o.count} item(s)`, "")],
  });
  add({
    id: "ops.active_visitors", title: "Visitors on campus", description: "Visitors currently signed in at the gate.",
    input: z.object({}).strict(), output: listOut, requiredPermissions: ["campus_ops:gate"], allowedRoles: OFFICE, mode: "read", sensitivity: "personal", timeoutMs: 8_000,
    run: async (_i, e) => asList(await e.deps.gate.listActiveVisitors(staffActor(e.ctx) as never, 4)),
    summarise: (o, l) => t(l, `${o.count} visitor(s) are on campus now.`, `अभी ${o.count} आगंतुक परिसर में हैं।`),
    citations: (o) => [src("gate_visitors", "Active visitors", `${o.count} on campus`, "")],
  });
  add({
    id: "ops.overdue_loans", title: "Overdue library loans", description: "Library books past their due date.",
    input: z.object({}).strict(), output: listOut, requiredPermissions: ["campus_ops:read"], allowedRoles: [...OFFICE, "teacher"], mode: "read", sensitivity: "internal", timeoutMs: 8_000,
    run: async (_i, e) => asList(await e.deps.library.listLoans(staffActor(e.ctx) as never, { overdue_only: true })),
    summarise: (o, l) => t(l, `${o.count} library loan(s) are overdue.`, `${o.count} पुस्तकें देय तिथि से अधिक हो चुकी हैं।`),
    citations: (o) => [src("library_loans", "Overdue loans", `${o.count} overdue`, "")],
  });

  add({
    id: "ops.health_summary", title: "Campus operational health", description: "Latest campus health state, nullable score, coverage, per-area scores and open review prompts. Aggregate only; read-only.",
    input: z.object({}).strict(), output: rec, requiredPermissions: ["ops:read"], allowedRoles: [...OFFICE, "trustee"], mode: "read", sensitivity: "internal", timeoutMs: 10_000,
    run: async (_i, e) => {
      const s = (await e.deps.ops.summary(staffActor(e.ctx) as never)) as Row;
      const snap = (s.snapshot ?? null) as Row | null, open = (s.open_alerts ?? {}) as Row;
      // only aggregates leave here: state, score (null when unscored), coverage, per-area scores, counts, references
      return { has_snapshot: s.has_snapshot === true, health_state: s.health_state, overall_score: s.overall_score ?? null, snapshot_id: snap?.id ?? null, snapshot_date: snap?.snapshot_date ?? null,
        coverage_pct: snap?.coverage_pct ?? null, domain_scores: snap?.domain_scores ?? null, coverage: snap?.coverage ?? null, last_successful_scan: s.last_successful_scan ?? null,
        open_alert_total: open.total ?? 0, open_alerts_by_severity: open.by_severity ?? {}, open_alerts_by_domain: open.by_domain ?? {}, message: s.message ?? null };
    },
    summarise: (o, l) => {
      if (!o.has_snapshot) return t(l, "No operational scan has been completed yet, so campus health is not assessed.", "अभी तक कोई परिचालन स्कैन पूरा नहीं हुआ है, इसलिए परिसर की स्थिति का आकलन नहीं हुआ है।");
      const open = num(o.open_alert_total);
      if (o.overall_score === null || o.overall_score === undefined) return t(l, `Campus health is not scored: too little current data (${num(o.coverage_pct)}% of areas assessed). ${open} open review prompt(s).`, `परिसर की स्थिति का स्कोर नहीं दिया गया: पर्याप्त ताज़ा डेटा नहीं (${num(o.coverage_pct)}% क्षेत्रों का आकलन)। ${open} समीक्षा संकेत खुले हैं।`);
      return t(l, `Campus health: ${String(o.health_state).replace("_", " ")}, score ${num(o.overall_score)}/100 (${num(o.coverage_pct)}% of areas assessed). ${open} open review prompt(s).`, `परिसर की स्थिति: ${String(o.health_state).replace("_", " ")}, स्कोर ${num(o.overall_score)}/100 (${num(o.coverage_pct)}% क्षेत्रों का आकलन)। ${open} समीक्षा संकेत खुले हैं।`);
    },
    citations: (o) => [src("ops_health_snapshot", "Operational health snapshot", o.has_snapshot ? `snapshot ${String(o.snapshot_date)}` : "no snapshot yet", String(o.snapshot_date ?? ""))],
  });

  add({
    id: "comms.threads", title: "Parent-teacher threads", description: "The caller's own conversations.",
    input: z.object({}).strict(), output: listOut, requiredPermissions: ["messaging:participate"], allowedRoles: ["teacher", "parent"], mode: "read", sensitivity: "personal", timeoutMs: 8_000,
    run: async (_i, e) => asList(await e.deps.messaging.list(staffActor(e.ctx) as never, { limit: 10, offset: 0 })),
    summarise: (o, l) => t(l, `You have ${o.count} recent conversation(s).`, `आपकी ${o.count} हाल की बातचीत हैं।`),
    citations: (o) => [src("messaging_conversations", "Conversations", `${o.count} thread(s)`, "")],
  });

  const draftOut = z.object({ proposal_type: z.string(), title: z.string(), body: z.string(), payload: rec });
  add({
    id: "propose.circular_draft", title: "Circular draft", description: "Drafts a circular for a person to review. Nothing is sent or published.",
    input: z.object({ topic: z.string().trim().min(3).max(160), key_points: z.array(z.string().trim().min(2).max(300)).min(1).max(8), audience: z.enum(["all", "parents", "students", "staff"]).default("all") }).strict(),
    output: draftOut, requiredPermissions: ["announcements:manage"], allowedRoles: OFFICE, mode: "propose", sensitivity: "internal", timeoutMs: 15_000,
    run: async (i, e) => {
      const lines = i.key_points.map((p: string) => `• ${p}`).join("\n");
      const template = `Dear ${i.audience === "all" ? "Parents, Students and Staff" : i.audience === "parents" ? "Parents" : i.audience === "students" ? "Students" : "Staff"},\n\n${i.topic}\n\n${lines}\n\nRegards,\n${e.ctx.schoolName}`;
      const body = e.polish ? await e.polish(template, "circular").catch(() => template) : template;
      return { proposal_type: "circular_draft", title: i.topic, body, payload: { audience: i.audience, key_points: i.key_points, status_note: "Draft only. Publishing is a separate human action." } };
    },
    summarise: (o, l) => t(l, `Drafted a circular "${o.title}" for review. It has not been published.`, `"${o.title}" परिपत्र का मसौदा समीक्षा हेतु तैयार है। इसे प्रकाशित नहीं किया गया है।`),
  });
  add({
    id: "propose.parent_reply_draft", title: "Parent reply draft", description: "Drafts a reply to a parent for the teacher to edit and send themselves.",
    input: z.object({ subject: z.string().trim().min(2).max(160), parent_concern: z.string().trim().min(2).max(600), key_points: z.array(z.string().trim().min(2).max(300)).min(1).max(6) }).strict(),
    output: draftOut, requiredPermissions: ["messaging:participate"], allowedRoles: ["teacher"], mode: "propose", sensitivity: "personal", timeoutMs: 15_000,
    run: async (i, e) => {
      const template = `Dear Parent,\n\nThank you for writing to us about "${i.subject}".\n\n${i.key_points.map((p: string) => `• ${p}`).join("\n")}\n\nPlease let me know if you would like to discuss this further.\n\nRegards`;
      const body = e.polish ? await e.polish(template, "parent_reply").catch(() => template) : template;
      return { proposal_type: "parent_reply_draft", title: `Re: ${i.subject}`, body, payload: { concern_summary: i.parent_concern.slice(0, 200), status_note: "Draft only. The teacher sends it." } };
    },
    summarise: (o, l) => t(l, `Drafted a reply "${o.title}" for you to review. It has not been sent.`, `"${o.title}" का उत्तर मसौदा आपकी समीक्षा के लिए तैयार है। इसे भेजा नहीं गया है।`),
  });
  add({
    id: "propose.substitution_plan", title: "Substitution plan", description: "Suggests substitute teachers for an absent teacher's periods, from the timetable. Nothing is assigned.",
    input: z.object({ date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), absent_staff_id: z.string().uuid() }).strict(),
    output: draftOut, requiredPermissions: ["timetable:manage"], allowedRoles: OFFICE, mode: "propose", sensitivity: "internal", timeoutMs: 15_000,
    run: async (i, e) => {
      if (!e.ctx.academicSessionId) throw new ApiError(422, "invalid_value", "no active academic session");
      const s = await e.deps.timetable.suggestSubstitutions(e.ctx.tenantId, { date: i.date, absent_staff_id: i.absent_staff_id, academic_session_id: e.ctx.academicSessionId });
      const list = asList((s as { suggestions?: unknown })?.suggestions ?? s);
      return { proposal_type: "substitution_plan", title: `Substitution plan for ${i.date}`, body: list.items.length ? list.items.map((x, n) => `${n + 1}. ${Object.entries(x).map(([k, v]) => `${k}: ${v}`).join(", ")}`).join("\n") : "No suitable substitute was found from the timetable.", payload: { date: i.date, absent_staff_id: i.absent_staff_id, suggestions: list.items, status_note: "Suggestions only. A person assigns the substitutes." } };
    },
    summarise: (o, l) => t(l, `Prepared "${o.title}" for review. No substitute has been assigned.`, `"${o.title}" समीक्षा हेतु तैयार है। कोई स्थानापन्न नियुक्त नहीं किया गया है।`),
  });
  return tools;
}

export interface AuditSink { (row: { tenantId: string; actor: string | null; action: string; resourceId: string; metadata: Row }): Promise<void> }

export function createToolRegistry(deps: ToolDeps, opts: { audit?: AuditSink; tools?: AnyTool[] } = {}) {
  const tools = opts.tools ?? buildTools();
  const byId = new Map(tools.map((x) => [x.id, x]));
  const accessible = (d: AnyTool, ctx: AiContext) => d.allowedRoles.includes(ctx.role) && d.requiredPermissions.every((p) => ctx.role !== "public" && can(ctx.role, p));

  async function audit(ctx: AiContext, id: string, ok: boolean, extra: Row) {
    try { await opts.audit?.({ tenantId: ctx.tenantId, actor: ctx.userId, action: "ai.tool_invoked", resourceId: id, metadata: { ok, role: ctx.role, ...extra } }); } catch { /* the audit write must not mask the result */ }
  }

  return {
    list: () => tools.map(({ id, title, description, requiredPermissions, allowedRoles, mode, sensitivity, timeoutMs }) => ({ id, title, description, requiredPermissions, allowedRoles, mode, sensitivity, timeoutMs })),
    get: (id: string) => byId.get(id),
    /** Tools this caller could run at all (role and permission), regardless of agent. */
    listFor: (ctx: AiContext) => tools.filter((d) => accessible(d, ctx)).map((d) => d.id),
    isAccessible: (id: string, ctx: AiContext) => { const d = byId.get(id); return !!d && (id === "knowledge.search" ? d.allowedRoles.includes(ctx.role) : accessible(d, ctx)); },

    /**
     * The only way a tool runs: validate input, check role + permission + the resource rule, call the service under a timeout,
     * validate the output, write the audit record. A denial and a failure are audited as well.
     */
    async invoke(id: string, raw: unknown, ctx: AiContext, env: { signal?: AbortSignal; polish?: ToolEnv["polish"] } = {}): Promise<ToolInvocation> {
      const d = byId.get(id);
      if (!d) throw new ApiError(404, "not_found", "unknown tool");
      const lang = ctx.language;
      try {
        if (!d.allowedRoles.includes(ctx.role) || !d.requiredPermissions.every((p) => ctx.role !== "public" && can(ctx.role, p))) throw new ApiError(403, "forbidden");
        const input = d.input.parse(raw ?? {});
        d.guard?.(input, ctx);
        const ac = new AbortController();
        const timer = setTimeout(() => ac.abort(), d.timeoutMs);
        const outer = env.signal;
        const onAbort = () => ac.abort();
        outer?.addEventListener("abort", onAbort);
        let output: unknown;
        try {
          output = await Promise.race([d.run(input, { ctx, deps, signal: ac.signal, polish: env.polish }), new Promise<never>((_, rej) => ac.signal.addEventListener("abort", () => rej(new ApiError(504, "tool_timeout"))))]);
        } finally { clearTimeout(timer); outer?.removeEventListener("abort", onAbort); }
        const valid = d.output.parse(output);
        const at = deps.now().toISOString();
        const cites = (d.citations?.(valid) ?? []).map((c) => ({ ...c, as_of: c.as_of || at }));
        await audit(ctx, id, true, { mode: d.mode });
        return { tool_id: id, ok: true, output: valid, summary: d.summarise(valid, lang), citations: cites, as_of: at, mode: d.mode };
      } catch (e) {
        await audit(ctx, id, false, { error: e instanceof ApiError ? e.code : "tool_failed" });
        throw e;
      }
    },
  };
}
export type ToolRegistry = ReturnType<typeof createToolRegistry>;
