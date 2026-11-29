import { z } from "zod";
import { ApiError } from "@/lib/api/errors";
import type { AiGateway } from "./gateway";
import type { ToolRegistry } from "./tool-registry";
import type { AiContext, Citation, Row } from "./types";

/**
 * Natural-language MIS. A question is turned into one metric from this fixed catalogue plus validated filters. The numbers
 * then come from the authoritative service behind that metric (never from a model, never from SQL a model wrote).
 */
export interface MetricDef { id: string; title: string; description: string; tool: string; filters: z.ZodType<Row>; keywords: RegExp }

const none = z.object({}).strict();
export const METRICS: MetricDef[] = [
  { id: "attendance_today", title: "Attendance today", description: "School-wide attendance today.", tool: "academic.attendance_today", filters: none, keywords: /attendance|उपस्थिति/ },
  { id: "low_attendance_sections", title: "Low-attendance classes", description: "Classes below an attendance threshold.", tool: "academic.low_attendance_sections", filters: z.object({ threshold_pct: z.number().min(1).max(100).default(75), days: z.number().int().min(1).max(90).default(1) }).strict(), keywords: /(low|below|under|less than|कम).*(attendance|उपस्थिति)|(attendance|उपस्थिति).*(low|below|under|less than|कम)/ },
  { id: "fee_collection", title: "Fee collection", description: "Billed, collected and pending fees.", tool: "finance.fee_collection", filters: none, keywords: /collection|collected|fees? (billed|pending)|वसूली/ },
  { id: "receivables", title: "Receivables", description: "Outstanding fees with ageing.", tool: "finance.receivables", filters: none, keywords: /receivable|outstanding|defaulter|dues|बकाया/ },
  { id: "pending_approvals", title: "Pending approvals", description: "Certificates and refunds awaiting approval.", tool: "portal.principal_overview", filters: none, keywords: /pending approvals?|awaiting approval|approvals?|लंबित|स्वीकृति/ },
  { id: "admissions_funnel", title: "Admissions funnel", description: "Applications by stage and conversion.", tool: "admissions.funnel", filters: none, keywords: /admission|funnel|application|प्रवेश/ },
  { id: "exam_publication_status", title: "Exam publication status", description: "Exam terms and whether results are published.", tool: "academic.exam_publication_status", filters: none, keywords: /(exam|result|परीक्षा|परिणाम).*(publish|status|प्रकाशित)|(publish|status).*(exam|result)/ },
];
const byId = new Map(METRICS.map((m) => [m.id, m]));

export const misQuery = z.object({
  question: z.string().trim().min(3).max(500).optional(),
  metric: z.enum(METRICS.map((m) => m.id) as [string, ...string[]]).optional(),
  filters: z.record(z.string(), z.unknown()).optional(),
  language: z.enum(["en", "hi"]).default("en"),
}).strict().refine((q) => q.question || q.metric, { message: "give a question or a metric" });

/** Specific metrics are tried before the general ones, so "low attendance" is not read as plain "attendance". */
const ORDER = ["low_attendance_sections", "exam_publication_status", "receivables", "fee_collection", "pending_approvals", "admissions_funnel", "attendance_today"];

export function classifyMetric(question: string): { metric: string; filters: Row } | null {
  const q = question.toLowerCase();
  for (const id of ORDER) {
    const m = byId.get(id)!;
    if (m.keywords.test(q)) {
      const th = /(\d{2,3})\s*%/.exec(q);
      return { metric: id, filters: id === "low_attendance_sections" && th ? { threshold_pct: Number(th[1]) } : {} };
    }
  }
  return null;
}

export interface MisAnswer { metric: string; title: string; filters: Row; answer: string; data: unknown; reported_at: string; source: string; citations: Citation[]; picked_by: "request" | "model" | "classifier" }

export function createNlMis(opts: { registry: ToolRegistry; gateway?: AiGateway; meter?: (ctx: AiContext) => Promise<void> }) {
  const catalogueFor = (ctx: AiContext) => METRICS.filter((m) => opts.registry.isAccessible(m.tool, ctx)).map(({ id, title, description, tool }) => ({ id, title, description, source: tool }));

  async function modelPick(ctx: AiContext, question: string): Promise<{ metric: string; filters: Row } | null> {
    if (!opts.gateway) return null;
    const choices = catalogueFor(ctx).map((m) => m.id);
    try {
      const r = await opts.gateway.generate({
        taskClass: "intent", sensitivity: "internal", language: ctx.language,
        systemPrompt: `Pick exactly one metric id from this list for the question and answer with JSON only, like {"metric":"<id>","filters":{}}. Metrics: ${choices.join(", ")}. If none fits answer {"metric":null}.`,
        userPrompt: question,
      }, { tenantId: ctx.tenantId, userId: ctx.userId, agentKey: "principal_intelligence", featureKey: "nl_mis.intent", grounded: false });
      const parsed = z.object({ metric: z.enum(choices as [string, ...string[]]).nullable(), filters: z.record(z.string(), z.unknown()).optional() }).safeParse(JSON.parse(r.text));
      return parsed.success && parsed.data.metric ? { metric: parsed.data.metric, filters: parsed.data.filters ?? {} } : null;
    } catch { return null; }
  }

  return {
    catalogue: catalogueFor,
    async query(ctx: AiContext, raw: unknown): Promise<MisAnswer> {
      const q = misQuery.parse(raw);
      const lctx = { ...ctx, language: q.language };
      await opts.meter?.(lctx);
      let pick: { metric: string; filters: Row; by: MisAnswer["picked_by"] } | null = null;
      if (q.metric) pick = { metric: q.metric, filters: q.filters ?? {}, by: "request" };
      else {
        const viaModel = await modelPick(lctx, q.question!);
        if (viaModel) pick = { ...viaModel, by: "model" };
        else { const c = classifyMetric(q.question!); if (c) pick = { ...c, by: "classifier" }; }
      }
      if (!pick) throw new ApiError(422, "unsupported_metric", "that question is not in the approved metric catalogue");
      const def = byId.get(pick.metric);
      if (!def) throw new ApiError(422, "unsupported_metric");
      const filters = def.filters.parse(pick.filters);
      const r = await opts.registry.invoke(def.tool, filters, lctx);
      return { metric: def.id, title: def.title, filters, answer: r.summary, data: r.output, reported_at: r.as_of, source: def.tool, citations: r.citations, picked_by: pick.by };
    },
  };
}
export type NlMis = ReturnType<typeof createNlMis>;
