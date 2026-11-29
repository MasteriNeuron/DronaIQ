"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  BookOpen,
  CalendarCheck2,
  GraduationCap,
  Megaphone,
  Users,
} from "lucide-react";
import { AccessDeniedState } from "@/components/portal/AccessDeniedState";
import { PortalEmptyState } from "@/components/portal/PortalEmptyState";
import { PortalErrorState } from "@/components/portal/PortalErrorState";
import { WorkspaceSwitcher } from "@/components/portal-nav/WorkspaceSwitcher";
import { SchoolChatbotCompanion } from "@/components/chatbot/SchoolChatbotCompanion";
import { PortalShell } from "@/components/portal/PortalShell";
import { PARENT_NAV } from "@/components/portal-nav/parentNav";
import { PortalSkeleton } from "@/components/portal/PortalSkeleton";
import {
  PortalApiError,
  markAllNotificationsRead,
  markNotificationRead,
} from "@/lib/portal/api";
import { AcademicProgressSection } from "./AcademicProgressSection";
import {
  acknowledgeParentAnnouncement,
  fetchParentDashboard,
  fetchParentSecondaryData,
} from "./api";
import { AttendanceAndFeesSection } from "./AttendanceAndFeesSection";
import { HomeworkAndExamsSection } from "./HomeworkAndExamsSection";
import { ParentCircularsSection } from "./ParentCircularsSection";
import { ParentHeaderAndChildSwitcher } from "./ParentHeaderAndChildSwitcher";
import { PaymentsAndMessagesSection } from "./PaymentsAndMessagesSection";
import type {
  ParentPortalIdentity,
  ParentPortalResponse,
  ParentSecondaryData,
} from "./types";

export interface ParentDashboardClientProps {
  identity: ParentPortalIdentity;
}

export function ParentDashboardClient({ identity }: ParentDashboardClientProps) {
  const [primary, setPrimary] = useState<ParentPortalResponse | null>(null);
  const [secondary, setSecondary] = useState<ParentSecondaryData | null>(null);
  const [selectedChildId, setSelectedChildId] = useState<string>("");
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<PortalApiError | null>(null);
  const [lastSyncedIso, setLastSyncedIso] = useState<string | null>(null);

  const activeAbortRef = useRef<AbortController | null>(null);

  const toPortalApiError = useCallback((err: unknown): PortalApiError => {
    if (err instanceof PortalApiError) return err;
    return new PortalApiError(
      "server",
      500,
      "unexpected_error",
      "An unexpected error occurred while loading the parent portal.",
    );
  }, []);

  const syncChildSelection = useCallback((data: ParentPortalResponse) => {
    setSelectedChildId((prev) => {
      if (prev && data.children.some((c) => c.student_id === prev)) return prev;
      return data.children[0]?.student_id ?? "";
    });
  }, []);

  const loadPortal = useCallback(
    async (isManualRefresh: boolean) => {
      activeAbortRef.current?.abort();
      const controller = new AbortController();
      activeAbortRef.current = controller;

      if (isManualRefresh) {
        setRefreshing(true);
      } else {
        setLoading(true);
      }
      setError(null);

      try {
        const [primaryResult, secondaryResult] = await Promise.allSettled([
          fetchParentDashboard(controller.signal),
          fetchParentSecondaryData(controller.signal),
        ]);

        if (controller.signal.aborted) return;

        if (primaryResult.status === "rejected") {
          const reason = primaryResult.reason;
          if (reason instanceof DOMException && reason.name === "AbortError") return;
          setError(toPortalApiError(reason));
          return;
        }

        setPrimary(primaryResult.value);
        syncChildSelection(primaryResult.value);
        if (secondaryResult.status === "fulfilled") {
          setSecondary(secondaryResult.value);
        }
        setError(null);
        setLastSyncedIso(new Date().toISOString());
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") return;
        setError(toPortalApiError(err));
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    },
    [syncChildSelection, toPortalApiError],
  );

  useEffect(() => {
    const controller = new AbortController();
    activeAbortRef.current = controller;

    void (async () => {
      try {
        const [primaryResult, secondaryResult] = await Promise.allSettled([
          fetchParentDashboard(controller.signal),
          fetchParentSecondaryData(controller.signal),
        ]);

        if (controller.signal.aborted) return;

        if (primaryResult.status === "rejected") {
          const reason = primaryResult.reason;
          if (reason instanceof DOMException && reason.name === "AbortError") return;
          setError(toPortalApiError(reason));
          return;
        }

        setPrimary(primaryResult.value);
        syncChildSelection(primaryResult.value);
        if (secondaryResult.status === "fulfilled") {
          setSecondary(secondaryResult.value);
        }
        setError(null);
        setLastSyncedIso(new Date().toISOString());
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") return;
        setError(toPortalApiError(err));
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      }
    })();

    return () => controller.abort();
  }, [syncChildSelection, toPortalApiError]);

  const handleMarkRead = async (id: string) => {
    try {
      await markNotificationRead(id);
      setSecondary((prev) => {
        if (!prev?.notifications) return prev;
        return {
          ...prev,
          notifications: {
            ...prev.notifications,
            unread_count: Math.max(0, prev.notifications.unread_count - 1),
            items: prev.notifications.items.filter((n) => n.id !== id),
          },
        };
      });
      setPrimary((prev) =>
        prev
          ? { ...prev, unread_notifications: Math.max(0, prev.unread_notifications - 1) }
          : prev,
      );
    } catch {
      // Leave current state intact on failure
    }
  };

  const handleMarkAllRead = async () => {
    try {
      await markAllNotificationsRead();
      setSecondary((prev) => {
        if (!prev?.notifications) return prev;
        return {
          ...prev,
          notifications: {
            ...prev.notifications,
            unread_count: 0,
            items: [],
          },
        };
      });
      setPrimary((prev) => (prev ? { ...prev, unread_notifications: 0 } : prev));
    } catch {
      // Leave current state intact on failure
    }
  };

  const handleAcknowledgeAnnouncement = async (announcementId: string) => {
    await acknowledgeParentAnnouncement(announcementId);
    setPrimary((prev) => {
      if (!prev) return prev;
      let decremented = false;
      const updated = prev.recent_announcements.map((a) => {
        if (a.id === announcementId && !a.acknowledged) {
          decremented = true;
          return { ...a, acknowledged: true };
        }
        return a;
      });
      return {
        ...prev,
        recent_announcements: updated,
        unacknowledged_announcements: decremented
          ? Math.max(0, prev.unacknowledged_announcements - 1)
          : prev.unacknowledged_announcements,
      };
    });
  };

  const unreadCount =
    secondary?.notifications?.unread_count ?? primary?.unread_notifications ?? 0;

  const shellProps = {
    roleLabel: "Parent",
    workspaceTitle: "Parent Portal",
    schoolName: identity.schoolName,
    userLabel: identity.guardianName || identity.userEmail,
    navGroups: PARENT_NAV,
    unreadCount,
    notifications: secondary?.notifications?.items ?? [],
    onMarkNotificationRead: handleMarkRead,
    onMarkAllRead: handleMarkAllRead,
    onRefresh: () => void loadPortal(true),
    isRefreshing: refreshing,
    homeHref: "/portal/parent",
    headerSlot: <WorkspaceSwitcher activeWorkspace="parent" role={identity.role} schoolName={identity.schoolName} />,
    drawerSlot: <WorkspaceSwitcher activeWorkspace="parent" role={identity.role} schoolName={identity.schoolName} variant="panel" />,
  };

  if (!loading && error?.kind === "unauthorized") {
    return (
      <PortalShell {...shellProps}>
        <AccessDeniedState mode="unauthorized" signInHref="/login" />
      </PortalShell>
    );
  }

  if (!loading && error?.kind === "forbidden") {
    return (
      <PortalShell {...shellProps}>
        <AccessDeniedState
          mode="forbidden"
          forbiddenTitle="Parent access required"
          forbiddenDescription="Your current account does not hold Parent portal permissions for this school."
          fallbackHref="/login"
          fallbackLabel="Switch account"
        />
      </PortalShell>
    );
  }

  if (loading && !primary) {
    return (
      <PortalShell {...shellProps}>
        <PortalSkeleton />
      </PortalShell>
    );
  }

  if (error && !primary) {
    return (
      <PortalShell {...shellProps}>
        <PortalErrorState
          message={error.message}
          onRetry={() => void loadPortal(false)}
          retrying={refreshing}
        />
      </PortalShell>
    );
  }

  if (!primary) {
    return (
      <PortalShell {...shellProps}>
        <PortalErrorState
          message="No parent portal data was returned by the server."
          onRetry={() => void loadPortal(false)}
          retrying={refreshing}
        />
      </PortalShell>
    );
  }

  const isStale = Boolean(error);
  const selectedChild =
    primary.children.find((c) => c.student_id === selectedChildId) ??
    primary.children[0] ??
    null;

  const selectedChildDetails = selectedChild
    ? secondary?.childrenDetails.find((d) => d.id === selectedChild.student_id) ?? null
    : null;

  const activeSectionIds = new Set(
    (selectedChildDetails?.enrollments ?? [])
      .filter((e) => e.enrollment_status !== "transferred" && e.enrollment_status !== "withdrawn")
      .map((e) => e.section_id),
  );

  const selectedMonthlyAttendance = selectedChild
    ? secondary?.attendanceByChild[selectedChild.student_id] ?? null
    : null;

  const childPayments = selectedChild
    ? (secondary?.paymentOrders ?? []).filter(
        (o) => o.student_id === selectedChild.student_id,
      )
    : [];

  const childReportCards = selectedChild
    ? (secondary?.reportCards ?? []).filter(
        (r) => r.student_id === selectedChild.student_id,
      )
    : [];

  const childHomework =
    selectedChild && activeSectionIds.size > 0
      ? (secondary?.homework ?? []).filter((h) => activeSectionIds.has(h.section_id))
      : [];

  const childConversations = selectedChild
    ? (secondary?.conversations ?? []).filter(
        (c) => c.student_id === selectedChild.student_id,
      )
    : [];

  return (
    <PortalShell
      {...shellProps}
      companion={
        <SchoolChatbotCompanion schoolName={identity.schoolName} role={identity.role} activeChild={selectedChild ? { studentId: selectedChild.student_id, name: selectedChild.full_name, classLabel: selectedChild.class, section: selectedChild.section } : null} />
      }
    >
      <div className="space-y-6 rounded-[24px] bg-[#F5F6FA] p-4 pb-20 sm:p-6 md:pb-6">
        {isStale && error ? (
          <PortalErrorState
            compact
            message={`Showing last synced family data — ${error.message}`}
            onRetry={() => void loadPortal(true)}
            retrying={refreshing}
          />
        ) : null}

        <ParentHeaderAndChildSwitcher
          identity={identity}
          childrenList={primary.children}
          selectedChild={selectedChild}
          selectedChildDetails={selectedChildDetails}
          onSelectChild={setSelectedChildId}
          lastSyncedIso={lastSyncedIso}
          onRefresh={() => void loadPortal(true)}
          refreshing={refreshing}
        />

        {!selectedChild ? (
          <div className="rounded-[20px] border border-[#E4E8F1] bg-white p-6">
            <PortalEmptyState
              icon={<Users className="h-5 w-5 text-[#2563D9]" />}
              title="No children linked to this guardian account"
              message="Ask your school office to link your guardian profile to your child's student admission record."
            />
          </div>
        ) : (
          <>
            <AttendanceAndFeesSection
              selectedChild={selectedChild}
              monthlyAttendance={selectedMonthlyAttendance}
              attendanceUnavailableReason={secondary?.attendanceUnavailableReason ?? null}
              childPayments={childPayments}
              paymentsUnavailableReason={secondary?.paymentsUnavailableReason ?? null}
            />

            <AcademicProgressSection
              childName={selectedChild.full_name}
              latestReportCard={selectedChild.latest_report_card}
              reportCards={childReportCards}
              examTerms={secondary?.examTerms ?? []}
            />

            <HomeworkAndExamsSection
              childName={selectedChild.full_name}
              pendingHomeworkCount={selectedChild.pending_homework}
              childHomework={childHomework}
              homeworkUnavailableReason={secondary?.homeworkUnavailableReason ?? null}
              examTerms={secondary?.examTerms ?? []}
            />

            <PaymentsAndMessagesSection
              childName={selectedChild.full_name}
              childPayments={childPayments}
              paymentsUnavailableReason={secondary?.paymentsUnavailableReason ?? null}
              childConversations={childConversations}
              allConversationsCount={secondary?.conversations.length ?? 0}
              conversationsUnavailableReason={secondary?.conversationsUnavailableReason ?? null}
              unreadMessagesCount={primary.unread_messages}
            />
          </>
        )}

        <ParentCircularsSection
          announcements={primary.recent_announcements}
          unacknowledgedCount={primary.unacknowledged_announcements}
          onAcknowledge={handleAcknowledgeAnnouncement}
        />

        {/* Mobile bottom quick navigation for one-hand thumb ergonomics */}
        <nav
          aria-label="Parent quick sections"
          className="fixed inset-x-3 bottom-3 z-20 flex items-center justify-around rounded-2xl border border-[#D8E3FB] bg-[#1648C7] px-2 py-2 text-[11px] font-medium text-white shadow-lg md:hidden"
        >
          <Link href="#attendance-fees" className="flex flex-col items-center gap-0.5 px-2 py-1 text-[#EEF3FF] hover:text-white">
            <CalendarCheck2 className="h-4 w-4 text-[#42BDE8]" aria-hidden="true" />
            <span>Fees &amp; Att</span>
          </Link>
          <Link href="#academics" className="flex flex-col items-center gap-0.5 px-2 py-1 text-[#EEF3FF] hover:text-white">
            <GraduationCap className="h-4 w-4 text-[#F3C84B]" aria-hidden="true" />
            <span>Results</span>
          </Link>
          <Link href="#homework-exams" className="flex flex-col items-center gap-0.5 px-2 py-1 text-[#EEF3FF] hover:text-white">
            <BookOpen className="h-4 w-4 text-[#42BDE8]" aria-hidden="true" />
            <span>Tasks</span>
          </Link>
          <Link href="#circulars" className="flex flex-col items-center gap-0.5 px-2 py-1 text-[#EEF3FF] hover:text-white">
            <Megaphone className="h-4 w-4 text-[#F59A3A]" aria-hidden="true" />
            <span>Circulars</span>
          </Link>
        </nav>
      </div>
    </PortalShell>
  );
}
