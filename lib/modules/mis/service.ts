import { call, type Rpc } from "@/lib/db/rpc";
import { ApiError } from "@/lib/api/errors";
import { z } from "zod";
import { isoDate, uuid } from "../common";
import { toCsv } from "../bulk-import/csv";
import { istDate } from "../attendance/service";

type Row = Record<string, unknown>;

const range = z.object({ academic_session_id: uuid.optional(), from: isoDate.optional(), to: isoDate.optional(), format: z.enum(["json", "csv"]).default("json") })
  .refine((q) => !q.from || !q.to || q.to >= q.from, { message: "to must not be before from", path: ["to"] });
const funnelQuery = z.object({ academic_session_id: uuid.optional(), format: z.enum(["json", "csv"]).default("json") });
const termQuery = z.object({ exam_term_id: uuid, format: z.enum(["json", "csv"]).default("json") });

export interface MisResult { data: Row; csv: () => string }

const flat = (rows: [string, string, unknown, unknown?][]) => toCsv(["section", "label", "value", "extra"], rows.map((r) => [r[0], r[1], r[2], r[3] ?? ""]));

export function createMisService(db: Rpc, opts: { now?: () => Date } = {}) {
  const today = () => istDate((opts.now ?? (() => new Date()))());

  async function session(tenantId: string, id?: string): Promise<{ id: string; starts_on: string; ends_on: string }> {
    const r = await call<{ items: Row[] }>(db, "academics_list", { p_tenant_id: tenantId, p_kind: "session", p_filters: {}, p_limit: 200, p_offset: 0 });
    const s = id ? r.items.find((x) => x.id === id) : r.items.find((x) => x.is_active);
    if (!s) throw new ApiError(404, "not_found", id ? "academic session not found" : "no active academic session");
    return { id: String(s.id), starts_on: String(s.starts_on), ends_on: String(s.ends_on) };
  }

  return {
    async financialSummary(tenantId: string, query: unknown): Promise<MisResult & { format: string }> {
      const q = range.parse(query ?? {});
      const s = await session(tenantId, q.academic_session_id);
      const from = q.from ?? s.starts_on, to = q.to ?? s.ends_on;
      const data = await call<Row>(db, "mis_financial_summary", { p_tenant_id: tenantId, p_from: from, p_to: to, p_as_of: today() });
      return { data: { academic_session_id: s.id, ...data }, format: q.format, csv: () => flat([
        ["totals", "billed_paise", data.billed_paise], ["totals", "collected_paise", data.collected_paise], ["totals", "pending_paise", data.pending_paise], ["totals", "refunded_paise", data.refunded_paise],
        ...((data.by_payment_mode as Row[]) ?? []).map((m): [string, string, unknown, unknown] => ["payment_mode", String(m.method), m.amount_paise, m.payments]),
        ...((data.by_class as Row[]) ?? []).map((m): [string, string, unknown, unknown] => ["class", String(m.class), m.billed_paise, `collected ${m.collected_paise}; pending ${m.pending_paise ?? 0}`]),
        ...((data.defaulter_aging as Row[]) ?? []).map((m): [string, string, unknown, unknown] => ["defaulter_aging", String(m.bucket), m.balance_paise, `${m.students} students / ${m.invoices} invoices`]),
      ]) };
    },
    async attendanceSummary(tenantId: string, query: unknown): Promise<MisResult & { format: string }> {
      const q = range.parse(query ?? {});
      const s = await session(tenantId, q.academic_session_id);
      const data = await call<Row>(db, "mis_attendance_summary", { p_tenant_id: tenantId, p_session_id: s.id, p_from: q.from ?? s.starts_on, p_to: q.to ?? today() });
      return { data: { academic_session_id: s.id, ...data }, format: q.format, csv: () => flat([
        ["school", "attendance_pct", data.school_attendance_pct], ["school", "chronic_absentees", data.chronic_absentees],
        ...((data.by_class as Row[]) ?? []).map((m): [string, string, unknown] => ["class", String(m.class), m.attendance_pct]),
      ]) };
    },
    async admissionsFunnel(tenantId: string, query: unknown): Promise<MisResult & { format: string }> {
      const q = funnelQuery.parse(query ?? {});
      const s = await session(tenantId, q.academic_session_id);
      const data = await call<Row>(db, "mis_admissions_funnel", { p_tenant_id: tenantId, p_session_id: s.id });
      return { data: { academic_session_id: s.id, ...data }, format: q.format, csv: () => flat([
        ...Object.entries(data.stages as Record<string, unknown>).map(([k, v]): [string, string, unknown] => ["stage", k, v]),
        ["summary", "total_applications", data.total_applications], ["summary", "conversion_rate_pct", data.conversion_rate_pct],
      ]) };
    },
    async academicsSummary(tenantId: string, query: unknown): Promise<MisResult & { format: string }> {
      const q = termQuery.parse(query ?? {});
      const data = await call<Row>(db, "mis_academics_summary", { p_tenant_id: tenantId, p_term_id: q.exam_term_id });
      return { data, format: q.format, csv: () => flat([
        ["term", "students", data.students], ["term", "pass_rate_pct", data.pass_rate_pct], ["term", "compartments", data.compartments], ["term", "average_pct", data.average_pct],
        ...((data.by_section as Row[]) ?? []).map((m): [string, string, unknown, unknown] => ["section", `${m.class} ${m.section}`, m.pass_rate_pct, `avg ${m.average_pct}; compartments ${m.compartments}; students ${m.students}`]),
      ]) };
    },
  };
}
export type MisService = ReturnType<typeof createMisService>;
