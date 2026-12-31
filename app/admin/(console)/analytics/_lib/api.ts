"use client";

export interface ReportColumn {
  key: string;
  label: string;
  type: "text" | "count" | "number" | "percent" | "money";
}

export interface ReportResult {
  report: string;
  label: string;
  columns: ReportColumn[];
  rows: Record<string, unknown>[];
  meta: Record<string, unknown>;
}

export interface CatalogEntry {
  key: string;
  label: string;
  category?: string;
  description?: string;
  allowed?: boolean;
  params?: string[];
}

export interface SavedReportRow {
  id: string;
  name: string;
  report_key: string;
  params: Record<string, unknown>;
  shared_roles?: string[];
  version?: number;
  created_at?: string;
  updated_at?: string;
}

export interface ScheduleRow {
  id: string;
  saved_id: string;
  saved_name?: string;
  report_key?: string;
  cadence: "daily" | "weekly" | "monthly";
  weekday: number | null;
  month_day: number | null;
  hour_ist: number;
  format: "csv" | "xlsx";
  active: boolean;
  subscribed?: boolean;
  next_run_at?: string | null;
}

export interface RunRow {
  id: string;
  report_key: string;
  label?: string;
  status?: string;
  row_count?: number;
  suppressed_rows?: number;
  created_at?: string;
}

export interface AuditRow {
  id?: string;
  action: string;
  report_key?: string;
  actor_id?: string;
  created_at?: string;
  details?: Record<string, unknown>;
}

export class AnalyticsApiError extends Error {
  status: number;
  code: string;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

async function reqJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      ...(init?.headers ?? {}),
    },
    credentials: "same-origin",
  });
  const text = await res.text();
  let parsed: unknown = null;
  try {
    parsed = text ? JSON.parse(text) : null;
  } catch {
    parsed = null;
  }
  if (!res.ok) {
    const obj = (parsed && typeof parsed === "object" ? parsed : {}) as Record<string, unknown>;
    const errObj = (obj.error && typeof obj.error === "object" ? obj.error : obj) as Record<string, unknown>;
    const code = typeof errObj.code === "string" ? errObj.code : `http_${res.status}`;
    const msg =
      typeof errObj.message === "string"
        ? errObj.message
        : res.status === 403
          ? "You do not have permission to access this report."
          : res.status === 404
            ? "Report or record not found within your campus scope."
            : `Request failed (${res.status}).`;
    throw new AnalyticsApiError(res.status, code, msg);
  }
  return parsed as T;
}

async function downloadFile(url: string, fallbackName: string, init?: RequestInit): Promise<string> {
  const res = await fetch(url, {
    ...init,
    credentials: "same-origin",
  });
  if (!res.ok) {
    throw new AnalyticsApiError(
      res.status,
      `http_${res.status}`,
      res.status === 403
        ? "Export denied for your role or campus scope."
        : `Export failed (${res.status}).`,
    );
  }
  const blob = await res.blob();
  const disp = res.headers.get("content-disposition") ?? "";
  const match = /filename="?([^";]+)"?/i.exec(disp);
  const filename = match?.[1] ?? fallbackName;
  const href = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = href;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(href);
  return filename;
}

export const analyticsApi = {
  // Core Reporting API (13 routes under /api/v1/reports/**)
  getDashboard: (campusId?: string) =>
    reqJson<Record<string, unknown>>(
      campusId ? `/api/v1/reports/dashboard?campus_id=${encodeURIComponent(campusId)}` : "/api/v1/reports/dashboard",
    ),
  getCatalog: () => reqJson<unknown>("/api/v1/reports/catalog"),
  runReport: (body: { report_key: string; params: Record<string, string | number | boolean | null>; use_cache: boolean }) =>
    reqJson<ReportResult>("/api/v1/reports/run", { method: "POST", body: JSON.stringify(body) }),
  exportReport: (body: { report_key: string; params: Record<string, string | number | boolean | null>; format: "csv" | "xlsx" }) =>
    downloadFile("/api/v1/reports/export", `${body.report_key}.${body.format}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }),

  listSaved: () => reqJson<unknown>("/api/v1/reports/saved"),
  createSaved: (body: {
    name: string;
    report_key: string;
    params: Record<string, string | number | boolean | null>;
    shared_roles: string[];
  }) => reqJson<SavedReportRow>("/api/v1/reports/saved", { method: "POST", body: JSON.stringify(body) }),
  updateSaved: (
    id: string,
    body: {
      name: string;
      report_key: string;
      params: Record<string, string | number | boolean | null>;
      shared_roles: string[];
      expected_version?: number;
    },
  ) => reqJson<SavedReportRow>(`/api/v1/reports/saved/${encodeURIComponent(id)}`, { method: "PUT", body: JSON.stringify(body) }),
  archiveSaved: (id: string) =>
    reqJson<Record<string, unknown>>(`/api/v1/reports/saved/${encodeURIComponent(id)}`, { method: "DELETE" }),
  runSaved: (id: string) => reqJson<ReportResult>(`/api/v1/reports/saved/${encodeURIComponent(id)}/run`),
  exportSaved: (id: string, format: "csv" | "xlsx") =>
    downloadFile(`/api/v1/reports/saved/${encodeURIComponent(id)}/run?format=${format}`, `saved-${id}.${format}`),

  listSchedules: () => reqJson<unknown>("/api/v1/reports/schedules"),
  createSchedule: (body: {
    saved_id: string;
    cadence: "daily" | "weekly" | "monthly";
    weekday: number | null;
    month_day: number | null;
    hour_ist: number;
    format: "csv" | "xlsx";
  }) => reqJson<ScheduleRow>("/api/v1/reports/schedules", { method: "POST", body: JSON.stringify(body) }),
  setScheduleActive: (id: string, active: boolean) =>
    reqJson<ScheduleRow>(`/api/v1/reports/schedules/${encodeURIComponent(id)}`, {
      method: "PATCH",
      body: JSON.stringify({ active }),
    }),
  subscribeSchedule: (id: string) =>
    reqJson<Record<string, unknown>>(`/api/v1/reports/schedules/${encodeURIComponent(id)}/subscription`, {
      method: "POST",
    }),
  unsubscribeSchedule: (id: string) =>
    reqJson<Record<string, unknown>>(`/api/v1/reports/schedules/${encodeURIComponent(id)}/subscription`, {
      method: "DELETE",
    }),

  listRuns: (limit = 50) => reqJson<unknown>(`/api/v1/reports/runs?limit=${limit}`),
  getRun: (id: string) => reqJson<ReportResult>(`/api/v1/reports/runs/${encodeURIComponent(id)}`),
  downloadRun: (id: string, format: "csv" | "xlsx") =>
    downloadFile(`/api/v1/reports/runs/${encodeURIComponent(id)}?format=${format}`, `run-${id}.${format}`),

  listAudit: (params?: { from?: string; to?: string; limit?: number }) => {
    const sp = new URLSearchParams();
    if (params?.from) sp.set("from", params.from);
    if (params?.to) sp.set("to", params.to);
    if (params?.limit) sp.set("limit", String(params.limit));
    const q = sp.toString();
    return reqJson<unknown>(q ? `/api/v1/reports/audit?${q}` : "/api/v1/reports/audit");
  },

  // MIS Summary API (4 routes under /api/v1/mis/**)
  getMisAcademics: (examTermId?: string) =>
    reqJson<Record<string, unknown>>(
      examTermId
        ? `/api/v1/mis/academics-summary?exam_term_id=${encodeURIComponent(examTermId)}`
        : "/api/v1/mis/academics-summary",
    ),
  getMisAdmissions: (sessionId?: string) =>
    reqJson<Record<string, unknown>>(
      sessionId
        ? `/api/v1/mis/admissions-funnel?academic_session_id=${encodeURIComponent(sessionId)}`
        : "/api/v1/mis/admissions-funnel",
    ),
  getMisAttendance: (params?: { academic_session_id?: string; from?: string; to?: string }) => {
    const sp = new URLSearchParams();
    if (params?.academic_session_id) sp.set("academic_session_id", params.academic_session_id);
    if (params?.from) sp.set("from", params.from);
    if (params?.to) sp.set("to", params.to);
    const q = sp.toString();
    return reqJson<Record<string, unknown>>(q ? `/api/v1/mis/attendance-summary?${q}` : "/api/v1/mis/attendance-summary");
  },
  getMisFinancial: (params?: { academic_session_id?: string; from?: string; to?: string }) => {
    const sp = new URLSearchParams();
    if (params?.academic_session_id) sp.set("academic_session_id", params.academic_session_id);
    if (params?.from) sp.set("from", params.from);
    if (params?.to) sp.set("to", params.to);
    const q = sp.toString();
    return reqJson<Record<string, unknown>>(q ? `/api/v1/mis/financial-summary?${q}` : "/api/v1/mis/financial-summary");
  },
};

export function extractArray<T>(payload: unknown, keys: string[]): T[] {
  if (Array.isArray(payload)) return payload as T[];
  if (payload && typeof payload === "object") {
    const obj = payload as Record<string, unknown>;
    for (const k of keys) {
      if (Array.isArray(obj[k])) return obj[k] as T[];
    }
  }
  return [];
}

export function formatReportCell(col: ReportColumn, row: Record<string, unknown>): { text: string; withheld: boolean } {
  if (row.suppressed === true && col.type !== "text") {
    return { text: "withheld", withheld: true };
  }
  const v = row[col.key];
  if (v === null || v === undefined) {
    if (col.type === "count") return { text: "withheld", withheld: true };
    return { text: "", withheld: false };
  }
  if (col.type === "money" && typeof v === "number") {
    return { text: `INR ${(v / 100).toFixed(2)}`, withheld: false };
  }
  if (col.type === "percent" && typeof v === "number") {
    return { text: `${v.toFixed(1)}%`, withheld: false };
  }
  if (typeof v === "object") return { text: JSON.stringify(v), withheld: false };
  return { text: String(v), withheld: false };
}
