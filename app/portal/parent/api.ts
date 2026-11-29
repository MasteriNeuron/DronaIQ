import { portalFetchJson } from "@/lib/portal/api";
import type { ExamTermItem, NotificationsListResponse } from "@/lib/portal/types";
import type {
  ChildMonthlyAttendance,
  GuardianChildDetails,
  ParentConversationItem,
  ParentHomeworkItem,
  ParentPaymentOrderItem,
  ParentPortalResponse,
  ParentReportCardItem,
  ParentSecondaryData,
} from "./types";

function isAbortError(err: unknown): boolean {
  return err instanceof DOMException && err.name === "AbortError";
}

function emptySecondaryData(): ParentSecondaryData {
  return {
    childrenDetails: [],
    attendanceByChild: {},
    attendanceUnavailableReason: null,
    reportCards: [],
    examTerms: [],
    homework: [],
    homeworkUnavailableReason: null,
    paymentOrders: [],
    paymentsUnavailableReason: null,
    conversations: [],
    conversationsUnavailableReason: null,
    notifications: null,
  };
}

/**
 * Fetches the authoritative Parent Portal bootstrap payload from GET /api/v1/portal/parent.
 */
export async function fetchParentDashboard(
  signal?: AbortSignal,
): Promise<ParentPortalResponse> {
  return portalFetchJson<ParentPortalResponse>("/api/v1/portal/parent", { signal });
}

/**
 * Concurrently fetches verified guardian-scoped endpoints to enrich the selected child view.
 * Secondary failures degrade gracefully into empty/unavailable per-widget states.
 */
export async function fetchParentSecondaryData(
  signal?: AbortSignal,
): Promise<ParentSecondaryData> {
  const [
    childrenRes,
    attendanceRes,
    reportCardsRes,
    termsRes,
    homeworkRes,
    paymentsRes,
    conversationsRes,
    notificationsRes,
  ] = await Promise.allSettled([
    portalFetchJson<{ items: GuardianChildDetails[] }>("/api/v1/guardians/me/children", {
      signal,
    }),
    portalFetchJson<{ month: string; items: ChildMonthlyAttendance[] }>(
      "/api/v1/attendance/my-children",
      { signal },
    ),
    portalFetchJson<{ items: ParentReportCardItem[] }>("/api/v1/report-cards", { signal }),
    portalFetchJson<{ items: ExamTermItem[] }>("/api/v1/exams/terms", { signal }),
    portalFetchJson<{ items: ParentHomeworkItem[] }>("/api/v1/homework", { signal }),
    portalFetchJson<{ total: number; items: ParentPaymentOrderItem[] }>(
      "/api/v1/payments/orders?limit=25",
      { signal },
    ),
    portalFetchJson<{ items: ParentConversationItem[] }>(
      "/api/v1/messages/conversations?limit=15",
      { signal },
    ),
    portalFetchJson<NotificationsListResponse>("/api/v1/notifications?unread=1&limit=10", {
      signal,
    }),
  ]);

  if (signal?.aborted) {
    return emptySecondaryData();
  }

  for (const res of [
    childrenRes,
    attendanceRes,
    reportCardsRes,
    termsRes,
    homeworkRes,
    paymentsRes,
    conversationsRes,
    notificationsRes,
  ]) {
    if (res.status === "rejected" && isAbortError(res.reason)) {
      return emptySecondaryData();
    }
  }

  const attendanceByChild: Record<string, ChildMonthlyAttendance> = {};
  if (attendanceRes.status === "fulfilled") {
    for (const item of attendanceRes.value.items ?? []) {
      attendanceByChild[item.student_id] = item;
    }
  }

  return {
    childrenDetails: childrenRes.status === "fulfilled" ? childrenRes.value.items ?? [] : [],
    attendanceByChild,
    attendanceUnavailableReason:
      attendanceRes.status === "rejected"
        ? attendanceRes.reason instanceof Error
          ? attendanceRes.reason.message
          : "Monthly attendance summary is unavailable."
        : null,
    reportCards: reportCardsRes.status === "fulfilled" ? reportCardsRes.value.items ?? [] : [],
    examTerms: termsRes.status === "fulfilled" ? termsRes.value.items ?? [] : [],
    homework: homeworkRes.status === "fulfilled" ? homeworkRes.value.items ?? [] : [],
    homeworkUnavailableReason:
      homeworkRes.status === "rejected"
        ? homeworkRes.reason instanceof Error
          ? homeworkRes.reason.message
          : "Homework schedule is unavailable."
        : null,
    paymentOrders: paymentsRes.status === "fulfilled" ? paymentsRes.value.items ?? [] : [],
    paymentsUnavailableReason:
      paymentsRes.status === "rejected"
        ? paymentsRes.reason instanceof Error
          ? paymentsRes.reason.message
          : "Payment records are unavailable."
        : null,
    conversations:
      conversationsRes.status === "fulfilled" ? conversationsRes.value.items ?? [] : [],
    conversationsUnavailableReason:
      conversationsRes.status === "rejected"
        ? conversationsRes.reason instanceof Error
          ? conversationsRes.reason.message
          : "Parent-teacher conversations are unavailable."
        : null,
    notifications: notificationsRes.status === "fulfilled" ? notificationsRes.value : null,
  };
}

/**
 * Records acknowledgement for a published circular requiring guardian confirmation.
 */
export async function acknowledgeParentAnnouncement(id: string): Promise<void> {
  await portalFetchJson<unknown>(`/api/v1/announcements/${encodeURIComponent(id)}/acknowledge`, {
    method: "POST",
    body: {},
  });
}
