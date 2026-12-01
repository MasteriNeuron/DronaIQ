"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  BookOpen,
  CalendarDays,
  CheckSquare,
  GraduationCap,
  LayoutDashboard,
  Megaphone,
  Trophy,
} from "lucide-react";
import { AccessDeniedState } from "@/components/portal/AccessDeniedState";
import { PortalErrorState } from "@/components/portal/PortalErrorState";
import { WorkspaceSwitcher } from "@/components/portal-nav/WorkspaceSwitcher";
import { SchoolChatbotCompanion } from "@/components/chatbot/SchoolChatbotCompanion";
import { PortalShell, type PortalNavGroup } from "@/components/portal/PortalShell";
import { PortalSkeleton } from "@/components/portal/PortalSkeleton";
import {
  PortalApiError,
  markAllNotificationsRead,
  markNotificationRead,
} from "@/lib/portal/api";
import { AcademicsAndRecognitionSection } from "./AcademicsAndRecognitionSection";
import { fetchStudentDashboard, fetchStudentSecondaryData } from "./api";
import { StudentHeader } from "./StudentHeader";
import { StudentNoticesAndCalendar } from "./StudentNoticesAndCalendar";
import { StudentSummaryStrip } from "./StudentSummaryStrip";
import { StudyPlanSection } from "./StudyPlanSection";
import type {
  StudentPortalIdentity,
  StudentPortalResponse,
  StudentSecondaryData,
} from "./types";

const STUDENT_NAV: readonly PortalNavGroup[] = [
  {
    group: "Study Space",
    items: [
      { label: "Learning Home", href: "/portal/student", icon: <LayoutDashboard className="h-4 w-4" /> },
      { label: "Today's Timetable", href: "/portal/student#timetable", icon: <BookOpen className="h-4 w-4" /> },
      { label: "Upcoming Homework", href: "/portal/student#homework", icon: <CheckSquare className="h-4 w-4" /> },
    ],
  },
  {
    group: "Progress & School",
    items: [
      { label: "Exams & Results", href: "/portal/student#results", icon: <GraduationCap className="h-4 w-4" /> },
      { label: "House Standings", href: "/portal/student#recognition", icon: <Trophy className="h-4 w-4" /> },
      { label: "School Notices", href: "/portal/student#notices", icon: <Megaphone className="h-4 w-4" /> },
      { label: "Calendar & Holidays", href: "/portal/student#calendar", icon: <CalendarDays className="h-4 w-4" /> },
    ],
  },
];

export interface StudentDashboardClientProps {
  identity: StudentPortalIdentity;
}

export function StudentDashboardClient({ identity }: StudentDashboardClientProps) {
  const [primary, setPrimary] = useState<StudentPortalResponse | null>(null);
  const [secondary, setSecondary] = useState<StudentSecondaryData | null>(null);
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
      "An unexpected error occurred while loading your learning workspace.",
    );
  }, []);

  const loadWorkspace = useCallback(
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
          fetchStudentDashboard(controller.signal),
          fetchStudentSecondaryData(controller.signal),
        ]);

        if (controller.signal.aborted) return;

        if (primaryResult.status === "rejected") {
          const reason = primaryResult.reason;
          if (reason instanceof DOMException && reason.name === "AbortError") return;
          setError(toPortalApiError(reason));
          return;
        }

        setPrimary(primaryResult.value);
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
    [toPortalApiError],
  );

  useEffect(() => {
    const controller = new AbortController();
    activeAbortRef.current = controller;

    void (async () => {
      try {
        const [primaryResult, secondaryResult] = await Promise.allSettled([
          fetchStudentDashboard(controller.signal),
          fetchStudentSecondaryData(controller.signal),
        ]);

        if (controller.signal.aborted) return;

        if (primaryResult.status === "rejected") {
          const reason = primaryResult.reason;
          if (reason instanceof DOMException && reason.name === "AbortError") return;
          setError(toPortalApiError(reason));
          return;
        }

        setPrimary(primaryResult.value);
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
  }, [toPortalApiError]);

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
      // Preserve current state if request fails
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
      // Preserve current state if request fails
    }
  };

  const unreadCount =
    secondary?.notifications?.unread_count ?? primary?.unread_notifications ?? 0;

  const shellProps = {
    roleLabel: "Student",
    workspaceTitle: "Student Learning Workspace",
    schoolName: identity.schoolName,
    userLabel: primary?.student.full_name || identity.studentName || identity.userEmail,
    navGroups: STUDENT_NAV,
    unreadCount,
    notifications: secondary?.notifications?.items ?? [],
    onMarkNotificationRead: handleMarkRead,
    onMarkAllRead: handleMarkAllRead,
    onRefresh: () => void loadWorkspace(true),
    isRefreshing: refreshing,
    homeHref: "/portal/student",
    headerSlot: <WorkspaceSwitcher activeWorkspace="student" role={identity.role} schoolName={identity.schoolName} />,
    drawerSlot: <WorkspaceSwitcher activeWorkspace="student" role={identity.role} schoolName={identity.schoolName} variant="panel" />,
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
          forbiddenTitle="Student access required"
          forbiddenDescription="Your current account does not hold Student portal permissions for this school."
          fallbackHref="/login"
          fallbackLabel="Switch account"
        />
      </PortalShell>
    );
  }

  if (!loading && error && error.status === 404 && !primary) {
    return (
      <PortalShell {...shellProps}>
        <PortalErrorState
          title="Student record not linked"
          message="Your login is not linked to an active student record for this school yet. Ask your school administrator to link your account."
          onRetry={() => void loadWorkspace(false)}
          retrying={refreshing}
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
          onRetry={() => void loadWorkspace(false)}
          retrying={refreshing}
        />
      </PortalShell>
    );
  }

  if (!primary) {
    return (
      <PortalShell {...shellProps}>
        <PortalErrorState
          message="No student workspace data was returned by the server."
          onRetry={() => void loadWorkspace(false)}
          retrying={refreshing}
        />
      </PortalShell>
    );
  }

  const isStale = Boolean(error);

  return (
    <PortalShell
      {...shellProps}
      companion={
        <SchoolChatbotCompanion schoolName={identity.schoolName} role={identity.role}  />
      }
    >
      <div className="space-y-6 rounded-[26px] bg-[#FAF7F2] p-4 sm:p-6">
        {isStale && error ? (
          <PortalErrorState
            compact
            message={`Showing last synced study data — ${error.message}`}
            onRetry={() => void loadWorkspace(true)}
            retrying={refreshing}
          />
        ) : null}

        <StudentHeader
          identity={identity}
          student={primary.student}
          lastSyncedIso={lastSyncedIso}
          onRefresh={() => void loadWorkspace(true)}
          refreshing={refreshing}
        />

        <StudentSummaryStrip
          primary={primary}
          attendance={secondary?.attendance ?? null}
          attendanceUnavailableReason={secondary?.attendanceUnavailableReason ?? null}
        />

        <StudyPlanSection
          primary={primary}
          bellPeriodsByNo={secondary?.bellPeriodsByNo ?? {}}
          bellScheduleName={secondary?.bellScheduleName ?? null}
        />

        <AcademicsAndRecognitionSection
          latestReportCard={primary.latest_report_card}
          reportCards={secondary?.reportCards ?? []}
          examTerms={secondary?.examTerms ?? []}
          houseStandings={secondary?.houseStandings ?? []}
          housesUnavailableReason={secondary?.housesUnavailableReason ?? null}
        />

        <StudentNoticesAndCalendar
          announcements={primary.recent_announcements}
          calendarEvents={secondary?.calendarEvents ?? []}
          calendarUnavailableReason={secondary?.calendarUnavailableReason ?? null}
        />

      </div>
    </PortalShell>
  );
}
