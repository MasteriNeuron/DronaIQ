"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  BookOpen,
  Building2,
  CalendarDays,
  ClipboardList,
  LayoutDashboard,
  Megaphone,
  MessageSquare,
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
import {
  buildTodaySchedule,
  fetchTeacherDashboard,
  fetchTeacherSecondaryData,
  getIstCurrentHm,
  resolveNextClass,
} from "./api";
import { AssignedSections } from "./AssignedSections";
import { HomeworkSnapshot } from "./HomeworkSnapshot";
import { NextClassCard } from "./NextClassCard";
import { ParentMessages } from "./ParentMessages";
import { TeacherHeader } from "./TeacherHeader";
import { TeacherKpiSection } from "./TeacherKpiSection";
import { TeacherNotices } from "./TeacherNotices";
import { TeacherQuickActions } from "./TeacherQuickActions";
import { TodaySchedule } from "./TodaySchedule";
import type {
  TeacherPortalIdentity,
  TeacherPortalResponse,
  TeacherSecondaryData,
} from "./types";

const TEACHER_NAV: readonly PortalNavGroup[] = [
  {
    group: "Daily Companion",
    items: [
      { label: "Teacher Workspace", href: "/portal/teacher", icon: <LayoutDashboard className="h-4 w-4" /> },
      { label: "Today's Schedule", href: "/portal/teacher#schedule", icon: <CalendarDays className="h-4 w-4" /> },
      { label: "Assigned Sections", href: "/portal/teacher#sections", icon: <BookOpen className="h-4 w-4" /> },
    ],
  },
  {
    group: "Classroom & Parents",
    items: [
      { label: "Homework Snapshot", href: "/portal/teacher#homework", icon: <ClipboardList className="h-4 w-4" /> },
      { label: "Parent Messages", href: "/portal/teacher#messages", icon: <MessageSquare className="h-4 w-4" /> },
      { label: "School Notices", href: "/portal/teacher#notices", icon: <Megaphone className="h-4 w-4" /> },
    ],
  },
  {
    group: "School Console",
    items: [
      { label: "Attendance Exceptions", href: "/dashboard", icon: <Building2 className="h-4 w-4" /> },
    ],
  },
];

export interface TeacherDashboardClientProps {
  identity: TeacherPortalIdentity;
}

export function TeacherDashboardClient({ identity }: TeacherDashboardClientProps) {
  const [primary, setPrimary] = useState<TeacherPortalResponse | null>(null);
  const [secondary, setSecondary] = useState<TeacherSecondaryData | null>(null);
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
      "An unexpected error occurred while loading the teacher workspace.",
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
          fetchTeacherDashboard(controller.signal),
          fetchTeacherSecondaryData(controller.signal),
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
          fetchTeacherDashboard(controller.signal),
          fetchTeacherSecondaryData(controller.signal),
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
      // Leave current state intact; user can retry via refresh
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
      // Leave current state intact
    }
  };

  const unreadCount =
    secondary?.notifications?.unread_count ?? primary?.unread_notifications ?? 0;

  const shellProps = {
    roleLabel: "Teacher",
    workspaceTitle: "Teacher Workspace",
    schoolName: identity.schoolName,
    userLabel: identity.teacherName || identity.userEmail,
    navGroups: TEACHER_NAV,
    unreadCount,
    notifications: secondary?.notifications?.items ?? [],
    onMarkNotificationRead: handleMarkRead,
    onMarkAllRead: handleMarkAllRead,
    onRefresh: () => void loadWorkspace(true),
    isRefreshing: refreshing,
    homeHref: "/portal/teacher",
    headerSlot: <WorkspaceSwitcher activeWorkspace="teacher" role={identity.role} schoolName={identity.schoolName} />,
    drawerSlot: <WorkspaceSwitcher activeWorkspace="teacher" role={identity.role} schoolName={identity.schoolName} variant="panel" />,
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
          forbiddenTitle="Teacher access required"
          forbiddenDescription="Your current account does not hold Teacher portal permissions for this school."
          fallbackHref="/dashboard"
        />
      </PortalShell>
    );
  }

  if (!loading && error && error.status === 404 && !primary) {
    return (
      <PortalShell {...shellProps}>
        <PortalErrorState
          title="Staff profile not linked"
          message="Your login is not linked to an active teacher profile for this school yet. Ask your school administrator to link your staff record."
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
          message="No teacher workspace data was returned by the server."
          onRetry={() => void loadWorkspace(false)}
          retrying={refreshing}
        />
      </PortalShell>
    );
  }

  const isStale = Boolean(error);
  const bellPeriodsByNo = secondary?.bellPeriodsByNo ?? {};
  const bellScheduleName = secondary?.bellScheduleName ?? null;
  const scheduleEntries = buildTodaySchedule(primary, bellPeriodsByNo);
  const nowHm = getIstCurrentHm();
  const nextClass = resolveNextClass(scheduleEntries, nowHm);

  const publishedHomeworkCount = secondary
    ? secondary.homework.filter((h) => h.status === "published").length
    : null;

  return (
    <PortalShell
      {...shellProps}
      companion={
        <SchoolChatbotCompanion schoolName={identity.schoolName} role={identity.role} assignedSections={primary.assigned_sections.map((x) => ({ sectionId: x.section_id, label: x.label }))} />
      }
    >
      <div className="space-y-6 rounded-[24px] bg-[#F5F6FA] p-4 sm:p-6">
        {isStale && error ? (
          <PortalErrorState
            compact
            message={`Showing last synced workspace data — ${error.message}`}
            onRetry={() => void loadWorkspace(true)}
            retrying={refreshing}
          />
        ) : null}

        <TeacherHeader
          identity={identity}
          lastSyncedIso={lastSyncedIso}
          onRefresh={() => void loadWorkspace(true)}
          refreshing={refreshing}
        />

        <NextClassCard
          resolution={nextClass}
          totalPeriodsToday={scheduleEntries.length}
          bellScheduleName={bellScheduleName}
        />

        <TeacherKpiSection
          primary={primary}
          publishedHomeworkCount={publishedHomeworkCount}
        />

        <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
          <div className="lg:col-span-2">
            <TodaySchedule
              entries={scheduleEntries}
              nowHm={nowHm}
              nextEntryKey={nextClass.entry?.key ?? null}
              bellScheduleName={bellScheduleName}
            />
          </div>

          <div>
            <TeacherQuickActions
              unmarkedAttendanceCount={primary.unmarked_attendance_sections.length}
              homeworkAwaitingGrading={primary.homework_awaiting_grading}
              unreadParentMessages={primary.unread_parent_messages}
              examTerms={secondary?.examTerms ?? []}
            />
          </div>
        </div>

        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <AssignedSections
            sections={primary.assigned_sections}
            unmarkedSections={primary.unmarked_attendance_sections}
          />

          <HomeworkSnapshot
            items={secondary?.homework ?? []}
            unavailableReason={secondary?.homeworkUnavailableReason ?? null}
            awaitingGradingCount={primary.homework_awaiting_grading}
            assignedSections={primary.assigned_sections}
            subjectsById={secondary?.subjectsById ?? {}}
          />
        </div>

        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <ParentMessages
            conversations={secondary?.conversations ?? []}
            unavailableReason={secondary?.conversationsUnavailableReason ?? null}
            unreadCount={primary.unread_parent_messages}
          />

          <TeacherNotices
            items={secondary?.announcements ?? []}
            unavailableReason={secondary?.announcementsUnavailableReason ?? null}
          />
        </div>
      </div>
    </PortalShell>
  );
}
