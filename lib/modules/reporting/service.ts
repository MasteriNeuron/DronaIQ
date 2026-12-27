import { ApiError } from "@/lib/api/errors";
import { call, RpcError, type Rpc } from "@/lib/db/rpc";
import * as S from "./schemas";
import { reportFile, type ReportResult } from "./exports";
import { istToday } from "@/lib/admin/format";

type Any = Record<string, unknown>;
export interface ReportCtx { tenantId: string; userId: string; role: string }
export interface ReportFile { filename: string; contentType: string; body: Buffer }

/** A database refusal becomes a safe API error. A 403 never says which rule refused; anything out of the person's scope is a 404 so existence is not revealed. */
export function mapReportingError(e: unknown): never {
  if (e instanceof ApiError) throw e;
  if (e instanceof RpcError) {
    const msg = e.message.replace(/^.*?: /, "");
    switch (e.code) {
      case "42501": throw new ApiError(403, "forbidden", "You do not have access to this report");
      case "P0404": throw new ApiError(404, "not_found", "That report or record was not found");
      case "P0409": throw new ApiError(409, "conflict", msg);
      case "P0413": throw new ApiError(409, "limit_reached", msg);
      case "P0414": throw new ApiError(429, "rate_limited", msg);
      case "P0503": throw new ApiError(503, "unavailable", msg);
      case "22023": throw new ApiError(422, "invalid_value", msg);
      default: throw new ApiError(500, "server_error");
    }
  }
  throw e;
}

const stamp = () => istToday();

/**
 * Analytics and reporting. The person always comes from the session. The database decides which reports a role may run, which campuses it covers, and which small groups are withheld;
 * a file is built only from a result the database has already made safe, so an export can never carry more than the screen did.
 */
export function createReportingService(db: Rpc) {
  const run = async <T = Any>(fn: string, args: Record<string, unknown>): Promise<T> => { try { return await call<T>(db, fn, args); } catch (e) { return mapReportingError(e); } };
  const base = (c: ReportCtx) => ({ p_tenant_id: c.tenantId, p_actor_id: c.userId });
  const id = (raw: unknown) => S.idParam.parse(raw);
  return {
    catalog: (c: ReportCtx) => run("report_catalog_v1", base(c)),
    dashboard: (c: ReportCtx, q: unknown) => { const p = S.dashboardQuery.parse(q ?? {}); return run("report_dashboard_v1", { ...base(c), p }); },
    run: (c: ReportCtx, body: unknown) => { const b = S.runBody.parse(body); return run("report_run_v1", { ...base(c), p_key: b.report_key, p_params: b.params, p_use_cache: b.use_cache }); },
    async export(c: ReportCtx, body: unknown): Promise<ReportFile> {
      const b = S.exportBody.parse(body);
      const r = await run<ReportResult>("report_export_v1", { ...base(c), p_key: b.report_key, p_params: b.params, p_format: b.format });
      return reportFile(r, b.format, stamp());
    },
    saved: {
      list: (c: ReportCtx) => run("report_saved_list_v1", base(c)),
      create: (c: ReportCtx, body: unknown) => { const b = S.savedBody.parse(body); return run("report_saved_save_v1", { ...base(c), p_id: null, p_name: b.name, p_key: b.report_key, p_params: b.params, p_shared_roles: b.shared_roles }); },
      update: (c: ReportCtx, savedId: string, body: unknown) => { const b = S.savedBody.parse(body); return run("report_saved_save_v1", { ...base(c), p_id: id(savedId), p_name: b.name, p_key: b.report_key, p_params: b.params, p_shared_roles: b.shared_roles, p_expected_version: b.expected_version ?? null }); },
      archive: (c: ReportCtx, savedId: string) => run("report_saved_archive_v1", { ...base(c), p_id: id(savedId) }),
      run: (c: ReportCtx, savedId: string) => run("report_saved_run_v1", { ...base(c), p_id: id(savedId) }),
      async export(c: ReportCtx, savedId: string, format: "csv" | "xlsx"): Promise<ReportFile> {
        S.savedRunBody.parse({ format });
        const r = await run<ReportResult>("report_saved_run_v1", { ...base(c), p_id: id(savedId), p_format: format });
        return reportFile(r, format, stamp());
      },
    },
    schedules: {
      list: (c: ReportCtx) => run("report_schedule_list_v1", base(c)),
      create: (c: ReportCtx, body: unknown) => { const b = S.scheduleBody.parse(body); return run("report_schedule_save_v1", { ...base(c), p_saved_id: b.saved_id, p_cadence: b.cadence, p_weekday: b.weekday, p_month_day: b.month_day, p_hour_ist: b.hour_ist, p_format: b.format }); },
      setActive: (c: ReportCtx, scheduleId: string, body: unknown) => run("report_schedule_set_active_v1", { ...base(c), p_id: id(scheduleId), p_active: S.scheduleActiveBody.parse(body).active }),
      subscribe: (c: ReportCtx, scheduleId: string) => run("report_subscribe_v1", { ...base(c), p_schedule_id: id(scheduleId) }),
      unsubscribe: (c: ReportCtx, scheduleId: string) => run("report_unsubscribe_v1", { ...base(c), p_schedule_id: id(scheduleId) }),
    },
    runs: {
      list: (c: ReportCtx, q: unknown) => run("report_runs_list_v1", { ...base(c), p_limit: S.runsQuery.parse(q ?? {}).limit ?? 50 }),
      get: (c: ReportCtx, runId: string) => run("report_run_get_v1", { ...base(c), p_run_id: id(runId) }),
      async download(c: ReportCtx, runId: string, format: "csv" | "xlsx"): Promise<ReportFile> {
        const r = await run<ReportResult>("report_run_get_v1", { ...base(c), p_run_id: id(runId) });
        return reportFile(r, format, stamp());
      },
    },
    audit: (c: ReportCtx, q: unknown) => { const b = S.auditQuery.parse(q ?? {}); return run("report_audit_list_v1", { ...base(c), p_from: b.from ?? null, p_to: b.to ?? null, p_limit: b.limit ?? 100 }); },
    /** Cron: runs every schedule that is due, school by school, as the schedule's owner. */
    runDue: (tenantId: string, limit = 25) => run<{ ran: number; failed: number; already_done: number; snapshots_expired: number }>("report_run_due_v1", { p_tenant_id: tenantId, p_limit: limit }),
  };
}
export type ReportingService = ReturnType<typeof createReportingService>;
