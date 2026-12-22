import { getIstTodayYmd } from "./format";
import type {
  AnnouncementItem,
  ExamTermItem,
  LeaveRequestItem,
  MisAcademicsSummaryResponse,
  MisAdmissionsFunnelResponse,
  NotificationsListResponse,
  PrincipalPortalResponse,
  PrincipalSecondaryData,
  RefundRecordItem,
  StaffAttendanceListResponse,
} from "./types";

export type PortalErrorKind = "unauthorized" | "forbidden" | "network" | "server";

export class PortalApiError extends Error {
  constructor(
    readonly kind: PortalErrorKind,
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = "PortalApiError";
  }
}

function classifyStatus(status: number): PortalErrorKind {
  if (status === 401) return "unauthorized";
  if (status === 403) return "forbidden";
  return "server";
}

function extractFilenameFromHeader(headerValue: string | null): string | null {
  if (!headerValue) return null;
  const match = /filename\*?=(?:UTF-8''|"?)([^";\r\n]+)"?/i.exec(headerValue);
  if (!match?.[1]) return null;
  try {
    return decodeURIComponent(match[1].trim());
  } catch {
    return match[1].trim();
  }
}

/**
 * Performs a same-origin JSON API request matching existing session/cookie auth and `no-store` caching.
 */
export async function portalFetchJson<T>(
  path: string,
  opts: {
    method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
    body?: unknown;
    signal?: AbortSignal;
    tenantId?: string;
    /** Extra request headers, such as Idempotency-Key. Content-Type and x-tenant-id are set from the other options. */
    headers?: Record<string, string>;
  } = {},
): Promise<T> {
  const method = opts.method ?? "GET";
  let res: Response;

  try {
    res = await fetch(path, {
      method,
      credentials: "same-origin",
      cache: "no-store",
      signal: opts.signal,
      headers: {
        ...(opts.headers ?? {}),
        ...(opts.body !== undefined ? { "Content-Type": "application/json" } : {}),
        ...(opts.tenantId ? { "x-tenant-id": opts.tenantId } : {}),
      },
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
    });
  } catch (err) {
    if (err instanceof DOMException && err.name === "AbortError") {
      throw err;
    }
    throw new PortalApiError(
      "network",
      0,
      "network_error",
      "Unable to reach DronaIQ servers. Please check your connection and try again.",
    );
  }

  let parsed: unknown = null;
  const text = await res.text();
  if (text) {
    try {
      parsed = JSON.parse(text);
    } catch {
      if (res.ok) {
        throw new PortalApiError(
          "server",
          res.status,
          "invalid_json",
          "Received an unexpected response format from the server.",
        );
      }
    }
  }

  if (!res.ok) {
    const errObj =
      parsed && typeof parsed === "object"
        ? (parsed as { error?: string; message?: string })
        : {};
    const code = typeof errObj.error === "string" ? errObj.error : `http_${res.status}`;
    const msg =
      typeof errObj.message === "string"
        ? errObj.message
        : res.status === 401
          ? "Your session has expired. Please sign in to continue."
          : res.status === 403
            ? "You do not have permission to access this resource."
            : "The server could not complete this request.";
    throw new PortalApiError(classifyStatus(res.status), res.status, code, msg);
  }

  return parsed as T;
}

/**
 * Fetches the authoritative Principal dashboard bootstrap payload.
 */
export async function fetchPrincipalDashboard(
  signal?: AbortSignal,
): Promise<PrincipalPortalResponse> {
  return portalFetchJson<PrincipalPortalResponse>("/api/v1/portal/principal", {
    signal,
  });
}

/**
 * Concurrently fetches verified secondary endpoints to enrich the dashboard.
 * Individual endpoint failures (e.g. plugin disabled -> 403) degrade gracefully without hiding primary data.
 */
export async function fetchPrincipalSecondaryData(
  signal?: AbortSignal,
): Promise<PrincipalSecondaryData> {
  const todayYmd = getIstTodayYmd();

  const [
    funnelRes,
    termsRes,
    announcementsRes,
    notificationsRes,
    refundsRes,
    leaveRes,
    staffAttRes,
  ] = await Promise.allSettled([
    portalFetchJson<MisAdmissionsFunnelResponse>("/api/v1/mis/admissions-funnel", { signal }),
    portalFetchJson<{ items: ExamTermItem[] }>("/api/v1/exams/terms", { signal }),
    portalFetchJson<{ items: AnnouncementItem[] }>(
      "/api/v1/announcements?limit=5&status=published",
      { signal },
    ),
    portalFetchJson<NotificationsListResponse>("/api/v1/notifications?unread=1&limit=10", {
      signal,
    }),
    portalFetchJson<{ items: RefundRecordItem[] }>(
      "/api/v1/payments/refunds?status=pending_approval&limit=5",
      { signal },
    ),
    portalFetchJson<{ items: LeaveRequestItem[] }>("/api/v1/leave/requests?status=pending", {
      signal,
    }),
    portalFetchJson<StaffAttendanceListResponse>(
      `/api/v1/staff-attendance?date=${encodeURIComponent(todayYmd)}`,
      { signal },
    ),
  ]);

  // If the request was aborted globally, propagate abort immediately
  for (const res of [
    funnelRes,
    termsRes,
    announcementsRes,
    notificationsRes,
    refundsRes,
    leaveRes,
    staffAttRes,
  ]) {
    if (res.status === "rejected" && res.reason instanceof DOMException && res.reason.name === "AbortError") {
      throw res.reason;
    }
  }

  const admissionsFunnel = funnelRes.status === "fulfilled" ? funnelRes.value : null;
  const admissionsFunnelUnavailableReason =
    funnelRes.status === "rejected"
      ? funnelRes.reason instanceof Error
        ? funnelRes.reason.message
        : "Admissions funnel report unavailable."
      : null;

  const examTerms = termsRes.status === "fulfilled" ? termsRes.value.items ?? [] : [];
  let academicsSummary: MisAcademicsSummaryResponse | null = null;
  let academicsUnavailableReason: string | null = null;

  if (examTerms.length > 0) {
    const preferredTerm =
      examTerms.find((t) => t.status === "published" || t.status === "locked") ??
      examTerms[0]!;
    try {
      academicsSummary = await portalFetchJson<MisAcademicsSummaryResponse>(
        `/api/v1/mis/academics-summary?exam_term_id=${encodeURIComponent(preferredTerm.id)}`,
        { signal },
      );
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") throw err;
      academicsUnavailableReason =
        err instanceof Error ? err.message : "Academic MIS summary is currently unavailable.";
    }
  } else {
    academicsUnavailableReason = "No examination terms have been created yet.";
  }

  return {
    admissionsFunnel,
    admissionsFunnelUnavailableReason,
    examTerms,
    academicsSummary,
    academicsUnavailableReason,
    announcements:
      announcementsRes.status === "fulfilled" ? announcementsRes.value.items ?? [] : [],
    notifications: notificationsRes.status === "fulfilled" ? notificationsRes.value : null,
    pendingRefunds: refundsRes.status === "fulfilled" ? refundsRes.value.items ?? [] : [],
    pendingLeaveRequests: leaveRes.status === "fulfilled" ? leaveRes.value.items ?? [] : [],
    staffAttendance: staffAttRes.status === "fulfilled" ? staffAttRes.value : null,
  };
}

/**
 * Fetches an authenticated MIS CSV export and triggers a clean browser download,
 * revoking the temporary object URL after initiating download.
 */
export async function downloadPortalCsv(
  path: string,
  fallbackFilename: string,
  signal?: AbortSignal,
): Promise<void> {
  let res: Response;
  try {
    res = await fetch(path, {
      method: "GET",
      credentials: "same-origin",
      cache: "no-store",
      signal,
    });
  } catch (err) {
    if (err instanceof DOMException && err.name === "AbortError") {
      throw err;
    }
    throw new PortalApiError(
      "network",
      0,
      "network_error",
      "Network error while downloading report.",
    );
  }

  if (!res.ok) {
    let message = `Unable to export report (HTTP ${res.status}).`;
    let code = `http_${res.status}`;
    try {
      const body = (await res.json()) as { error?: string; message?: string };
      if (body.error) code = body.error;
      if (body.message) message = body.message;
      else if (res.status === 403) {
        message = "This MIS report module is not enabled or permitted for your role.";
      } else if (res.status === 404) {
        message = "Required session or term data for this report was not found.";
      }
    } catch {
      // ignore non-JSON error body
    }
    throw new PortalApiError(classifyStatus(res.status), res.status, code, message);
  }

  const blob = await res.blob();
  const filename =
    extractFilenameFromHeader(res.headers.get("Content-Disposition")) ?? fallbackFilename;

  const objectUrl = URL.createObjectURL(blob);
  try {
    const anchor = document.createElement("a");
    anchor.href = objectUrl;
    anchor.download = filename;
    anchor.rel = "noopener";
    document.body.appendChild(anchor);
    anchor.click();
    document.body.removeChild(anchor);
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export async function markNotificationRead(id: string): Promise<void> {
  await portalFetchJson<{ ok: boolean }>(`/api/v1/notifications/${encodeURIComponent(id)}/read`, {
    method: "POST",
  });
}

export async function markAllNotificationsRead(): Promise<void> {
  await portalFetchJson<{ updated: number }>("/api/v1/notifications/read-all", {
    method: "POST",
  });
}
