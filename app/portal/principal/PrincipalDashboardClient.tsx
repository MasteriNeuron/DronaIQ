"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  Activity,
  Award,
  BookOpen,
  CalendarDays,
  CheckCircle2,
  ClipboardCheck,
  Download,
  FileText,
  IndianRupee,
  UserCheck,
  UserPlus,
  Users,
} from "lucide-react";
import { AccessDeniedState } from "@/components/portal/AccessDeniedState";
import { ActionQueueItem } from "@/components/portal/ActionQueueItem";
import { CircularItem } from "@/components/portal/CircularItem";
import { PortalEmptyState } from "@/components/portal/PortalEmptyState";
import { PortalErrorState } from "@/components/portal/PortalErrorState";
import { WorkspaceSwitcher } from "@/components/portal-nav/WorkspaceSwitcher";
import { SchoolChatbotCompanion } from "@/components/chatbot/SchoolChatbotCompanion";
import { PortalShell } from "@/components/portal/PortalShell";
import { PRINCIPAL_NAV } from "@/components/portal-nav/principalNav";
import { PortalSkeleton } from "@/components/portal/PortalSkeleton";
import { SectionCard } from "@/components/portal/SectionCard";
import { StatCard } from "@/components/portal/StatCard";
import { StatusBadge, type StatusBadgeVariant } from "@/components/portal/StatusBadge";
import {
  PortalApiError,
  downloadPortalCsv,
  fetchPrincipalDashboard,
  fetchPrincipalSecondaryData,
  markAllNotificationsRead,
  markNotificationRead,
  portalFetchJson,
} from "@/lib/portal/api";
import {
  formatInrCompactFromPaise,
  formatInrFromPaise,
  formatIstDate,
  formatIstDateTime,
  formatPct,
  getIstGreeting,
} from "@/lib/portal/format";
import type {
  MisAcademicsSummaryResponse,
  PortalIdentity,
  PrincipalPortalResponse,
  PrincipalSecondaryData,
} from "@/lib/portal/types";

const ADMISSION_STAGE_LABELS: Record<string, string> = {
  submitted: "Submitted",
  under_review: "Under review",
  shortlisted: "Shortlisted",
  seat_offered: "Seat offered",
  enrolled: "Enrolled",
  rejected: "Rejected",
  withdrawn: "Withdrawn",
  draft: "Draft",
};

const CERTIFICATE_LABELS: Record<string, string> = {
  tc: "Transfer Certificate",
  bonafide: "Bonafide Certificate",
  character: "Character Certificate",
  study: "Study Certificate",
  achievement: "Achievement Certificate",
  migration: "Migration Certificate",
};

function formatAudienceLabel(roles: readonly string[]): string {
  if (roles.includes("all")) return "Whole school";
  return roles.map((r) => r.replace(/_/g, " ")).join(", ");
}

function formatRoleBadge(role: string | null): string {
  if (!role) return "Principal";
  if (role === "super_admin") return "Super Admin";
  if (role === "admin_staff") return "Admin Staff";
  return "Principal";
}

export interface PrincipalDashboardClientProps {
  identity: PortalIdentity;
}

export function PrincipalDashboardClient({ identity }: PrincipalDashboardClientProps) {
  const [primary, setPrimary] = useState<PrincipalPortalResponse | null>(null);
  const [secondary, setSecondary] = useState<PrincipalSecondaryData | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<PortalApiError | null>(null);
  const [lastSyncedIso, setLastSyncedIso] = useState<string | null>(null);

  const [selectedTermId, setSelectedTermId] = useState<string>("");
  const [academicsOverride, setAcademicsOverride] =
    useState<MisAcademicsSummaryResponse | null>(null);
  const [academicsError, setAcademicsError] = useState<string | null>(null);
  const [loadingTerm, setLoadingTerm] = useState(false);

  const [exportingKey, setExportingKey] = useState<string | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);

  const activeAbortRef = useRef<AbortController | null>(null);

  // the main figures and the side panels (notices, approvals, terms...) load side by side; the page shows the main figures
  // as soon as they arrive instead of waiting for the slowest side panel, and each side panel fills in when its data lands
  const [secondaryPending, setSecondaryPending] = useState(true);

  const applySecondary = useCallback((secondaryData: PrincipalSecondaryData) => {
      setSecondary(secondaryData);

      const terms = secondaryData.examTerms;
      const defaultTerm =
        terms.find((t) => t.status === "published" || t.status === "locked") ?? terms[0];
      setSelectedTermId(defaultTerm?.id ?? "");
      setAcademicsOverride(secondaryData.academicsSummary);
      setAcademicsError(secondaryData.academicsUnavailableReason);
    },
    [],
  );

  const applyLoadedData = useCallback(
    (primaryData: PrincipalPortalResponse, secondaryData: PrincipalSecondaryData) => {
      setPrimary(primaryData);
      setError(null);
      setLastSyncedIso(new Date().toISOString());
      applySecondary(secondaryData);
    },
    [applySecondary],
  );

  const toPortalApiError = useCallback((err: unknown): PortalApiError => {
    if (err instanceof PortalApiError) return err;
    return new PortalApiError(
      "server",
      500,
      "unexpected_error",
      "An unexpected error occurred while loading the command centre.",
    );
  }, []);

  const loadDashboard = useCallback(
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
        const [primaryData, secondaryData] = await Promise.all([
          fetchPrincipalDashboard(controller.signal),
          fetchPrincipalSecondaryData(controller.signal),
        ]);

        if (controller.signal.aborted) return;
        applyLoadedData(primaryData, secondaryData);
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
    [applyLoadedData, toPortalApiError],
  );

  useEffect(() => {
    const controller = new AbortController();
    activeAbortRef.current = controller;

    // both requests start together; neither waits for the other
    const secondaryRequest = fetchPrincipalSecondaryData(controller.signal);
    void (async () => {
      try {
        const primaryData = await fetchPrincipalDashboard(controller.signal);
        if (controller.signal.aborted) return;
        setPrimary(primaryData);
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
    void (async () => {
      try {
        const secondaryData = await secondaryRequest;
        if (controller.signal.aborted) return;
        applySecondary(secondaryData);
      } catch {
        // the side panels show their own empty or unavailable state; the main figures are unaffected
      } finally {
        if (!controller.signal.aborted) setSecondaryPending(false);
      }
    })();

    return () => controller.abort();
  }, [applySecondary, toPortalApiError]);

  const handleTermChange = async (termId: string) => {
    setSelectedTermId(termId);
    if (!termId) return;
    setLoadingTerm(true);
    setAcademicsError(null);
    try {
      const summary = await portalFetchJson<MisAcademicsSummaryResponse>(
        `/api/v1/mis/academics-summary?exam_term_id=${encodeURIComponent(termId)}`,
      );
      setAcademicsOverride(summary);
    } catch (err) {
      setAcademicsOverride(null);
      setAcademicsError(
        err instanceof Error ? err.message : "Academic MIS summary is unavailable.",
      );
    } finally {
      setLoadingTerm(false);
    }
  };

  const handleExport = async (key: string, path: string, fallbackName: string) => {
    setExportingKey(key);
    setExportError(null);
    try {
      await downloadPortalCsv(path, fallbackName);
    } catch (err) {
      setExportError(
        err instanceof Error ? err.message : "Failed to download CSV export.",
      );
    } finally {
      setExportingKey(null);
    }
  };

  const handleMarkRead = async (id: string) => {
    try {
      await markNotificationRead(id);
      setSecondary((prev) => {
        if (!prev?.notifications) return prev;
        const nextItems = prev.notifications.items.filter((n) => n.id !== id);
        return {
          ...prev,
          notifications: {
            ...prev.notifications,
            unread_count: Math.max(0, prev.notifications.unread_count - 1),
            items: nextItems,
          },
        };
      });
      setPrimary((prev) =>
        prev
          ? { ...prev, unread_notifications: Math.max(0, prev.unread_notifications - 1) }
          : prev,
      );
    } catch {
      // Leave current state intact on failure; user can retry via refresh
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
    roleLabel: formatRoleBadge(identity.role),
    workspaceTitle: "Principal Command Centre",
    schoolName: identity.schoolName,
    userLabel: identity.userEmail,
    navGroups: PRINCIPAL_NAV,
    unreadCount,
    notifications: secondary?.notifications?.items ?? [],
    onMarkNotificationRead: handleMarkRead,
    onMarkAllRead: handleMarkAllRead,
    onRefresh: () => void loadDashboard(true),
    isRefreshing: refreshing,
    homeHref: "/portal/principal",
    headerSlot: <WorkspaceSwitcher activeWorkspace="principal" role={identity.role} schoolName={identity.schoolName} />,
    drawerSlot: <WorkspaceSwitcher activeWorkspace="principal" role={identity.role} schoolName={identity.schoolName} variant="panel" />,
  };

  // Auth / initial error states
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
          forbiddenTitle="Principal access required"
          forbiddenDescription="Your current account does not hold Principal, Super Admin, or Admin Staff portal permissions for this school."
          fallbackHref="/dashboard"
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
          onRetry={() => void loadDashboard(false)}
          retrying={refreshing}
        />
      </PortalShell>
    );
  }

  if (!primary) {
    return (
      <PortalShell {...shellProps}>
        <PortalErrorState
          message="No dashboard data was returned by the server."
          onRetry={() => void loadDashboard(false)}
          retrying={refreshing}
        />
      </PortalShell>
    );
  }

  const isStale = Boolean(error);
  const pulse = primary.attendance_pulse;
  const fin = primary.financial_snapshot;

  // Staff attendance derivation from verified /api/v1/staff-attendance endpoint
  const staffItems = secondary?.staffAttendance?.items ?? null;
  const staffTotal = staffItems ? staffItems.length : null;
  const staffPresent = staffItems
    ? staffItems.filter((s) => s.status === "present" || s.status === "late").length
    : null;

  // Attendance KPI status
  const attendanceStatus: { label: string; variant: StatusBadgeVariant } =
    pulse.overall_attendance_pct === null
      ? { label: "Awaiting roll-call", variant: "neutral" }
      : pulse.overall_attendance_pct >= 85
        ? { label: "Healthy", variant: "success" }
        : { label: "Below 85%", variant: "warning" };

  // Financial KPI status
  const financialStatus: { label: string; variant: StatusBadgeVariant } | undefined =
    fin.billed_paise === 0 && fin.collected_paise === 0
      ? undefined
      : fin.pending_paise === 0
        ? { label: "Cleared", variant: "success" }
        : { label: "Dues open", variant: "warning" };

  // Admissions KPI derivation (authoritative MIS funnel when enabled, else recent_applications)
  const funnel = secondary?.admissionsFunnel ?? null;
  const activeInquiriesCount = funnel
    ? (funnel.stages.submitted ?? 0) +
      (funnel.stages.under_review ?? 0) +
      (funnel.stages.shortlisted ?? 0)
    : null;
  const pendingEnrollmentsCount = funnel ? (funnel.stages.seat_offered ?? 0) : null;

  // Pending Approvals deduplicated count
  const certCount = primary.pending_certificate_approvals.count;
  const refundCount = primary.pending_refund_approvals.count;
  const leaveCount = secondary?.pendingLeaveRequests.length ?? 0;
  const totalApprovalCount = certCount + refundCount + leaveCount;

  // Unified Action Queue (deduplicated across underlying resources)
  const actionItems = [
    ...(secondary?.pendingRefunds.length
      ? secondary.pendingRefunds.map((r) => ({
          key: `refund:${r.id}`,
          title: `Refund approval requested (${formatInrFromPaise(r.amount_paise)})`,
          description: r.reason,
          referenceId: `REF-${r.id.slice(0, 8)}`,
          createdAt: formatIstDateTime(r.created_at),
          statusLabel: "Pending approval",
          statusVariant: "warning" as StatusBadgeVariant,
          priorityLabel: "Principal sign-off",
          priorityVariant: "danger" as StatusBadgeVariant,
          href: "/dashboard/fees",
        }))
      : refundCount > 0
        ? [
            {
              key: "refund:summary",
              title: `${refundCount} refund request${refundCount === 1 ? "" : "s"} awaiting approval`,
              description: `Total requested value: ${formatInrFromPaise(primary.pending_refund_approvals.amount_paise)}`,
              referenceId: null,
              createdAt: null,
              statusLabel: "Pending approval",
              statusVariant: "warning" as StatusBadgeVariant,
              priorityLabel: "Principal sign-off",
              priorityVariant: "danger" as StatusBadgeVariant,
              href: "/dashboard/fees",
            },
          ]
        : []),

    ...primary.pending_certificate_approvals.items.map((c) => ({
      key: `cert:${c.id}`,
      title: `${CERTIFICATE_LABELS[c.certificate_type] ?? c.certificate_type} awaiting approval`,
      description: "Maker-checker sign-off required before certificate issuance.",
      referenceId: `CERT-${c.id.slice(0, 8)}`,
      createdAt: formatIstDateTime(c.created_at),
      statusLabel: "Pending approval",
      statusVariant: "info" as StatusBadgeVariant,
      priorityLabel: null,
      priorityVariant: "neutral" as StatusBadgeVariant,
      href: "/dashboard/compliance",
    })),

    ...(secondary?.pendingLeaveRequests ?? []).map((lr) => ({
      key: `leave:${lr.id}`,
      title: `Staff leave request (${lr.leave_type.toUpperCase()} · ${lr.total_days} day${lr.total_days === 1 ? "" : "s"})`,
      description: `${formatIstDate(lr.starts_on)} to ${formatIstDate(lr.ends_on)} — ${lr.reason}`,
      referenceId: `LVE-${lr.id.slice(0, 8)}`,
      createdAt: formatIstDateTime(lr.created_at),
      statusLabel: "Pending review",
      statusVariant: "warning" as StatusBadgeVariant,
      priorityLabel: null,
      priorityVariant: "neutral" as StatusBadgeVariant,
      href: null,
    })),

    ...(secondary?.notifications?.items.slice(0, 3) ?? []).map((n) => ({
      key: `notif:${n.id}`,
      title: n.title,
      description: n.body,
      referenceId: n.category.toUpperCase(),
      createdAt: formatIstDateTime(n.created_at),
      statusLabel: "Unread alert",
      statusVariant: "neutral" as StatusBadgeVariant,
      priorityLabel: null,
      priorityVariant: "neutral" as StatusBadgeVariant,
      href: null,
    })),
  ];

  const activeAcademics = academicsOverride ?? secondary?.academicsSummary ?? null;
  const funnelStages = funnel
    ? Object.entries(funnel.stages).filter(([, count]) => typeof count === "number")
    : [];
  const funnelMax = Math.max(1, ...funnelStages.map(([, c]) => c));

  const misExports = [
    {
      key: "financial",
      title: "Financial Summary",
      subtitle: "Fee billing, collections, payment modes & aging",
      href: "/api/v1/mis/financial-summary?format=csv",
      fallbackName: "financial-summary.csv",
      available: true,
      unavailableText: "",
    },
    {
      key: "attendance",
      title: "Attendance Summary",
      subtitle: "School & class attendance rates and chronic absentees",
      href: "/api/v1/mis/attendance-summary?format=csv",
      fallbackName: "attendance-summary.csv",
      available: true,
      unavailableText: "",
    },
    {
      key: "admissions",
      title: "Admissions Funnel",
      subtitle: "Stage-by-stage applications and enrollment conversion",
      href: "/api/v1/mis/admissions-funnel?format=csv",
      fallbackName: "admissions-funnel.csv",
      available: true,
      unavailableText: "",
    },
    {
      key: "academics",
      title: "Academics Summary",
      subtitle: "Exam term pass rates, averages & section breakdown",
      href: selectedTermId
        ? `/api/v1/mis/academics-summary?exam_term_id=${encodeURIComponent(selectedTermId)}&format=csv`
        : "",
      fallbackName: "academics-summary.csv",
      available: Boolean(selectedTermId),
      unavailableText: "Requires at least one examination term",
    },
  ];

  return (
    <PortalShell
      {...shellProps}
      companion={
        <SchoolChatbotCompanion schoolName={identity.schoolName} role={identity.role}  />
      }
    >
      <div className="space-y-6">
        {/* Page Header */}
        <div className="flex flex-col justify-between gap-4 border-b border-[#E2E8F0] pb-5 sm:flex-row sm:items-end">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2 text-xs font-medium text-[#167C80]">
              <span>{getIstGreeting()}</span>
              {identity.schoolName ? (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="text-[#64748B]">{identity.schoolName}</span>
                </>
              ) : null}
              {identity.academicSessionName ? (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="text-[#64748B]">Session {identity.academicSessionName}</span>
                </>
              ) : null}
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="font-sans text-2xl font-semibold tracking-tight text-[#14283F] sm:text-[1.75rem]">
                Principal Command Centre
              </h1>
              {isStale ? <StatusBadge variant="warning">Stale data</StatusBadge> : null}
            </div>

            <p className="text-sm text-[#64748B]">
              Daily institutional pulse for{" "}
              <span className="font-medium text-[#14283F]">
                {formatIstDate(pulse.date)}
              </span>
              {lastSyncedIso ? (
                <span className="text-xs text-[#64748B]">
                  {" "}
                  · Synced {formatIstDateTime(lastSyncedIso)} IST
                </span>
              ) : null}
            </p>
          </div>
        </div>

        {/* Stale-data warning when a manual refresh failed after initial load */}
        {isStale && error ? (
          <PortalErrorState
            compact
            message={`Refresh failed (${error.message}). Showing previously fetched figures.`}
            onRetry={() => void loadDashboard(true)}
            retrying={refreshing}
          />
        ) : null}

        {/* Four Primary KPI Cards */}
        <section
          aria-label="Key institutional indicators"
          className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4"
        >
          <StatCard
            label="Today's Attendance Pulse"
            value={
              pulse.overall_attendance_pct !== null
                ? formatPct(pulse.overall_attendance_pct)
                : pulse.total_sections === 0
                  ? "0%"
                  : "Pending"
            }
            status={attendanceStatus}
            accent="teal"
            icon={<UserCheck className="h-4 w-4" />}
            subtitle={
              <div className="space-y-0.5">
                <p>
                  {pulse.marked_sections}/{pulse.total_sections} sections marked ·{" "}
                  {pulse.total_absent} absent · {pulse.total_late} late
                </p>
                {staffPresent !== null && staffTotal !== null ? (
                  <p className="text-[#14283F]">
                    Staff today: {staffPresent}/{staffTotal} present
                  </p>
                ) : null}
              </div>
            }
          />

          <StatCard
            label="Fee Collection (This Month)"
            value={formatInrCompactFromPaise(fin.collected_paise)}
            valueTitle={formatInrFromPaise(fin.collected_paise)}
            status={financialStatus}
            accent="navy"
            icon={<IndianRupee className="h-4 w-4" />}
            subtitle={
              <div className="space-y-0.5">
                <p title={formatInrFromPaise(fin.pending_paise)}>
                  Pending dues: {formatInrCompactFromPaise(fin.pending_paise)}
                </p>
                <p title={formatInrFromPaise(fin.billed_paise)}>
                  Monthly billed: {formatInrCompactFromPaise(fin.billed_paise)}
                </p>
              </div>
            }
          />

          <StatCard
            label="Admissions Funnel"
            value={
              funnel
                ? String(funnel.total_applications)
                : String(primary.recent_applications.length)
            }
            status={
              funnel?.conversion_rate_pct != null
                ? {
                    label: `${formatPct(funnel.conversion_rate_pct)} enrolled`,
                    variant: "info",
                  }
                : undefined
            }
            accent="teal"
            icon={<UserPlus className="h-4 w-4" />}
            subtitle={
              funnel ? (
                <p>
                  {activeInquiriesCount} active review · {pendingEnrollmentsCount} seat
                  offered · {funnel.stages.enrolled ?? 0} enrolled
                </p>
              ) : (
                <p>
                  Recent applications shown ({primary.recent_applications.length}); MIS funnel
                  unavailable
                </p>
              )
            }
          />

          <StatCard
            label="Pending Approvals"
            value={String(totalApprovalCount)}
            status={
              totalApprovalCount > 0
                ? { label: "Needs review", variant: "warning" }
                : { label: "Clear", variant: "success" }
            }
            accent={totalApprovalCount > 0 ? "amber" : "green"}
            icon={<ClipboardCheck className="h-4 w-4" />}
            subtitle={
              <p>
                {certCount} cert{certCount === 1 ? "" : "s"} · {refundCount} refund
                {refundCount === 1 ? "" : "s"} · {leaveCount} leave ·{" "}
                {unreadCount} unread alert{unreadCount === 1 ? "" : "s"}
              </p>
            }
          />
        </section>

        {/* Action Queue + Attendance Pulse Exceptions */}
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
          <SectionCard
            id="action-queue"
            title="Action Queue & Governance"
            description="Pending certificates, refund requests, staff leave reviews, and priority alerts."
            className="lg:col-span-2"
            actionLink={{ label: "Compliance console", href: "/dashboard/compliance" }}
            empty={{
              isEmpty: actionItems.length === 0,
              content: (
                <PortalEmptyState
                  icon={<CheckCircle2 className="h-5 w-5 text-[#15803D]" />}
                  message="No pending actions. You're all caught up."
                />
              ),
            }}
          >
            <div className="space-y-3">
              {actionItems.map((item) => (
                <ActionQueueItem
                  key={item.key}
                  title={item.title}
                  description={item.description}
                  referenceId={item.referenceId}
                  createdAt={item.createdAt}
                  statusLabel={item.statusLabel}
                  statusVariant={item.statusVariant}
                  priorityLabel={item.priorityLabel}
                  priorityVariant={item.priorityVariant}
                  href={item.href}
                />
              ))}
            </div>
          </SectionCard>

          <SectionCard
            title="Attendance Exceptions"
            description="Unmarked roll-calls and sections below 85% today."
            empty={{
              isEmpty:
                pulse.unmarked_sections.length === 0 &&
                pulse.low_attendance_sections.length === 0,
              content: (
                <PortalEmptyState
                  icon={<Activity className="h-5 w-5 text-[#15803D]" />}
                  message={
                    pulse.total_sections === 0
                      ? "No active sections configured for this session."
                      : "All sections are marked and above 85% attendance."
                  }
                />
              ),
            }}
          >
            <div className="space-y-4">
              {pulse.unmarked_sections.length > 0 ? (
                <div>
                  <p className="mb-2 text-xs font-semibold text-[#64748B]">
                    Unmarked roll-call ({pulse.unmarked_sections.length})
                  </p>
                  <ul className="space-y-2">
                    {pulse.unmarked_sections.slice(0, 6).map((s) => (
                      <li
                        key={s.section_id}
                        className="flex items-center justify-between gap-2 rounded-lg border border-[#E2E8F0] bg-[#F5F7F8] px-3 py-2 text-xs"
                      >
                        <span className="font-medium text-[#14283F]">{s.label}</span>
                        <StatusBadge variant="warning">{s.enrolled} enrolled</StatusBadge>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}

              {pulse.low_attendance_sections.length > 0 ? (
                <div>
                  <p className="mb-2 text-xs font-semibold text-[#64748B]">
                    Below 85% attendance ({pulse.low_attendance_sections.length})
                  </p>
                  <ul className="space-y-2">
                    {pulse.low_attendance_sections.slice(0, 6).map((s) => (
                      <li
                        key={s.section_id}
                        className="flex items-center justify-between gap-2 rounded-lg border border-red-200 bg-red-50/50 px-3 py-2 text-xs"
                      >
                        <span className="font-medium text-[#14283F]">{s.label}</span>
                        <StatusBadge variant="danger">
                          {formatPct(s.attendance_pct)}
                        </StatusBadge>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
            </div>
          </SectionCard>
        </div>

        {/* Admissions & Academic Snapshot */}
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <SectionCard
            title="Admissions Snapshot"
            description="Current academic session pipeline stages and newest applications."
            actionLink={{ label: "Open admissions", href: "/dashboard/admissions" }}
            empty={{
              isEmpty: !funnel && primary.recent_applications.length === 0,
              content: (
                <PortalEmptyState
                  icon={<Users className="h-5 w-5" />}
                  message="No admissions applications recorded for the active session yet."
                />
              ),
            }}
          >
            <div className="space-y-5">
              {funnel ? (
                <div className="space-y-2.5">
                  {funnelStages.map(([stage, count]) => (
                    <div key={stage} className="space-y-1">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-medium text-[#14283F]">
                          {ADMISSION_STAGE_LABELS[stage] ?? stage.replace(/_/g, " ")}
                        </span>
                        <span className="font-semibold text-[#14283F] tabular-nums">
                          {count}
                        </span>
                      </div>
                      <progress
                        value={count}
                        max={funnelMax}
                        aria-label={ADMISSION_STAGE_LABELS[stage] ?? stage}
                        className="block h-2 w-full overflow-hidden rounded-full [&::-moz-progress-bar]:bg-[#167C80] [&::-webkit-progress-bar]:bg-slate-100 [&::-webkit-progress-value]:bg-[#167C80]"
                      />
                    </div>
                  ))}
                </div>
              ) : secondary?.admissionsFunnelUnavailableReason ? (
                <p className="rounded-lg border border-[#E2E8F0] bg-[#F5F7F8] px-3 py-2 text-xs text-[#64748B]">
                  Pipeline stage summary unavailable: {secondary.admissionsFunnelUnavailableReason}
                </p>
              ) : null}

              {primary.recent_applications.length > 0 ? (
                <div className="border-t border-[#E2E8F0] pt-4">
                  <p className="mb-2.5 text-xs font-semibold text-[#64748B]">
                    Recent Applications
                  </p>
                  <ul className="divide-y divide-[#E2E8F0]">
                    {primary.recent_applications.map((app) => (
                      <li
                        key={app.id}
                        className="flex flex-wrap items-center justify-between gap-2 py-2 text-xs"
                      >
                        <div className="min-w-0">
                          <p className="font-medium text-[#14283F]">
                            {app.applicant ?? "Unnamed applicant"}
                          </p>
                          <p className="font-mono text-[11px] text-[#64748B]">
                            {app.application_no} · {formatIstDate(app.created_at)}
                          </p>
                        </div>
                        <StatusBadge
                          variant={
                            app.status === "enrolled"
                              ? "success"
                              : app.status === "rejected" || app.status === "withdrawn"
                                ? "danger"
                                : "info"
                          }
                        >
                          {ADMISSION_STAGE_LABELS[app.status] ?? app.status}
                        </StatusBadge>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
            </div>
          </SectionCard>

          <SectionCard
            id="academics-snapshot"
            title="Academic Snapshot"
            description="Verified examination term outcomes and section-level pass summary."
            action={
              secondary && secondary.examTerms.length > 0 ? (
                <label className="flex items-center gap-2 text-xs text-[#64748B]">
                  <span className="sr-only">Select examination term</span>
                  <select
                    value={selectedTermId}
                    onChange={(e) => void handleTermChange(e.target.value)}
                    disabled={loadingTerm}
                    className="rounded-lg border border-[#E2E8F0] bg-white px-2.5 py-1.5 text-xs font-medium text-[#14283F] focus:border-[#167C80] focus:outline-none"
                  >
                    {secondary.examTerms.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name} ({t.term_code})
                      </option>
                    ))}
                  </select>
                </label>
              ) : undefined
            }
            empty={{
              isEmpty: !loadingTerm && !activeAcademics,
              content: (
                <PortalEmptyState
                  icon={<BookOpen className="h-5 w-5" />}
                  message={
                    academicsError ??
                    "Academic term metrics will appear once examination report cards are published."
                  }
                />
              ),
            }}
          >
            {loadingTerm ? (
              <div className="space-y-3" aria-busy="true">
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  {[0, 1, 2, 3].map((k) => (
                    <div key={k} className="h-16 animate-pulse rounded-lg bg-slate-100" />
                  ))}
                </div>
                <div className="h-28 animate-pulse rounded-lg bg-slate-100" />
              </div>
            ) : activeAcademics ? (
              <div className="space-y-4">
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  <div className="rounded-lg border border-[#E2E8F0] bg-[#F5F7F8] p-3">
                    <p className="text-[11px] font-medium text-[#64748B]">Evaluated</p>
                    <p className="mt-1 text-lg font-semibold text-[#14283F] tabular-nums">
                      {activeAcademics.students}
                    </p>
                  </div>
                  <div className="rounded-lg border border-[#E2E8F0] bg-[#F5F7F8] p-3">
                    <p className="text-[11px] font-medium text-[#64748B]">Pass Rate</p>
                    <p className="mt-1 text-lg font-semibold text-[#15803D] tabular-nums">
                      {formatPct(activeAcademics.pass_rate_pct)}
                    </p>
                  </div>
                  <div className="rounded-lg border border-[#E2E8F0] bg-[#F5F7F8] p-3">
                    <p className="text-[11px] font-medium text-[#64748B]">Mean Score</p>
                    <p className="mt-1 text-lg font-semibold text-[#14283F] tabular-nums">
                      {formatPct(activeAcademics.average_pct)}
                    </p>
                  </div>
                  <div className="rounded-lg border border-[#E2E8F0] bg-[#F5F7F8] p-3">
                    <p className="text-[11px] font-medium text-[#64748B]">Compartments</p>
                    <p className="mt-1 text-lg font-semibold text-[#92600A] tabular-nums">
                      {activeAcademics.compartments}
                    </p>
                  </div>
                </div>

                {activeAcademics.by_section.length > 0 ? (
                  <div className="overflow-x-auto">
                    <table className="min-w-full text-left text-xs">
                      <thead className="border-b border-[#E2E8F0] text-[#64748B]">
                        <tr>
                          <th scope="col" className="py-2 pr-3 font-semibold">
                            Class / Section
                          </th>
                          <th scope="col" className="px-2 py-2 font-semibold">
                            Students
                          </th>
                          <th scope="col" className="px-2 py-2 font-semibold">
                            Pass %
                          </th>
                          <th scope="col" className="pl-2 py-2 font-semibold">
                            Avg %
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#E2E8F0]">
                        {activeAcademics.by_section.slice(0, 6).map((row) => (
                          <tr key={`${row.class}-${row.section}`}>
                            <td className="py-2 pr-3 font-medium text-[#14283F]">
                              {row.class} {row.section}
                            </td>
                            <td className="px-2 py-2 tabular-nums text-[#64748B]">
                              {row.students}
                            </td>
                            <td className="px-2 py-2 tabular-nums text-[#15803D]">
                              {formatPct(row.pass_rate_pct)}
                            </td>
                            <td className="pl-2 py-2 tabular-nums text-[#14283F]">
                              {formatPct(row.average_pct)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <p className="text-xs text-[#64748B]">
                    No published report cards recorded for this term yet.
                  </p>
                )}
              </div>
            ) : null}
          </SectionCard>
        </div>

        {/* Recent Circulars & Quick MIS CSV Exports */}
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <SectionCard
            id="recent-notices"
            title="Recent Circulars & Notices"
            description="Latest published announcements visible to school leadership."
            empty={{
              isEmpty: !secondary || secondary.announcements.length === 0,
              content: (
                <PortalEmptyState
                  icon={<CalendarDays className="h-5 w-5" />}
                  message={secondaryPending && !secondary ? "Loading notices…" : "No published notices yet."}
                />
              ),
            }}
          >
            <div>
              {secondary?.announcements.map((a) => (
                <CircularItem
                  key={a.id}
                  title={a.localized_title ?? a.title}
                  preview={a.localized_body ?? a.body}
                  publishedDate={formatIstDate(a.publish_at)}
                  audienceLabel={formatAudienceLabel(a.audience_roles)}
                  categoryLabel={a.category}
                  priority={a.priority}
                  circularNo={a.circular_no}
                  isPinned={a.is_pinned}
                />
              ))}
            </div>
          </SectionCard>

          <SectionCard
            id="mis-exports"
            title="Quick MIS CSV Exports"
            description="Download live institutional MIS spreadsheets with formula-injection protection."
            footer={
              <span>
                Exports use your active Principal session and respect tenant-level plugin permissions.
              </span>
            }
          >
            <div className="space-y-3">
              {exportError ? (
                <PortalErrorState compact message={exportError} />
              ) : null}

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {misExports.map((exp) => {
                  const isDownloading = exportingKey === exp.key;
                  return (
                    <div
                      key={exp.key}
                      className="flex flex-col justify-between gap-3 rounded-lg border border-[#E2E8F0] bg-[#F5F7F8]/60 p-3.5"
                    >
                      <div className="space-y-1">
                        <div className="flex items-center gap-2">
                          <FileText
                            className="h-4 w-4 shrink-0 text-[#167C80]"
                            aria-hidden="true"
                          />
                          <h3 className="font-sans text-sm font-semibold text-[#14283F]">
                            {exp.title}
                          </h3>
                        </div>
                        <p className="text-xs leading-relaxed text-[#64748B]">
                          {exp.available ? exp.subtitle : exp.unavailableText}
                        </p>
                      </div>

                      {exp.available ? (
                        <button
                          type="button"
                          onClick={() =>
                            void handleExport(exp.key, exp.href, exp.fallbackName)
                          }
                          disabled={isDownloading}
                          className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-[#E2E8F0] bg-white px-3 py-1.5 text-xs font-medium text-[#14283F] transition hover:border-[#167C80] hover:text-[#167C80] disabled:opacity-60"
                        >
                          <Download
                            className={`h-3.5 w-3.5 ${isDownloading ? "animate-bounce" : ""}`}
                            aria-hidden="true"
                          />
                          <span>{isDownloading ? "Downloading..." : "Download CSV"}</span>
                        </button>
                      ) : (
                        <StatusBadge variant="neutral">Unavailable</StatusBadge>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          </SectionCard>
        </div>

        {/* Compliance / Governance Quick Strip */}
        <footer className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#E2E8F0] bg-white px-5 py-3.5 text-xs text-[#64748B]">
          <div className="flex items-center gap-2">
            <Award className="h-4 w-4 text-[#167C80]" aria-hidden="true" />
            <span>
              All figures reflect live records from{" "}
              <code className="font-mono text-[11px] text-[#14283F]">
                /api/v1/portal/principal
              </code>{" "}
              and active MIS endpoints.
            </span>
          </div>
          <span>IST (Asia/Kolkata)</span>
        </footer>
      </div>
    </PortalShell>
  );
}
