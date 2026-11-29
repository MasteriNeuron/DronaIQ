import { BookMarked, CalendarDays, GraduationCap, RefreshCw } from "lucide-react";
import { formatIstDate, formatIstDateTime, getIstGreeting, getIstTodayYmd } from "@/lib/portal/format";
import type { StudentPortalIdentity, StudentProfileSummary } from "./types";

export interface StudentHeaderProps {
  identity: StudentPortalIdentity;
  student: StudentProfileSummary | null;
  lastSyncedIso: string | null;
  onRefresh: () => void;
  refreshing: boolean;
}

export function StudentHeader({
  identity,
  student,
  lastSyncedIso,
  onRefresh,
  refreshing,
}: StudentHeaderProps) {
  const greeting = getIstGreeting();
  const displayName = student?.full_name?.trim() || identity.studentName?.trim() || null;
  const classText = student?.class || identity.classLabel || null;
  const sectionText = student?.section || identity.sectionLabel || null;
  const classSectionLabel =
    classText && sectionText
      ? `${classText} · Section ${sectionText}`
      : classText
        ? classText
        : sectionText
          ? `Section ${sectionText}`
          : null;

  return (
    <header className="relative overflow-hidden rounded-[24px] border border-[#EAE4DA] bg-gradient-to-br from-[#FFF9F2] via-[#FFFFFF] to-[#F3F5FF] p-5 shadow-xs sm:p-6">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <div className="min-w-0 space-y-2.5">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-[#1E293B] px-3 py-1 font-medium text-white">
              <CalendarDays className="h-3.5 w-3.5 text-[#FBBF24]" aria-hidden="true" />
              <span>{formatIstDate(getIstTodayYmd())}</span>
            </span>

            {identity.schoolName ? (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-[#EAE4DA] bg-white px-3 py-1 font-medium text-[#1E293B]">
                <GraduationCap className="h-3.5 w-3.5 text-[#4F46E5]" aria-hidden="true" />
                <span className="truncate">{identity.schoolName}</span>
              </span>
            ) : null}

            {identity.academicSessionName ? (
              <span className="inline-flex items-center rounded-full bg-[#EEF2FF] px-3 py-1 font-semibold text-[#4338CA]">
                Session {identity.academicSessionName}
              </span>
            ) : null}
          </div>

          <div>
            <h1 className="font-sans text-2xl font-bold tracking-tight text-[#17243D] sm:text-[1.75rem]">
              {displayName ? `${greeting}, ${displayName}` : `${greeting}`}
            </h1>
            <p className="mt-1 text-sm text-[#64748B]">
              Student Learning Workspace — your daily classes, upcoming assignments, and progress.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 pt-0.5 text-xs">
            {classSectionLabel ? (
              <span className="inline-flex items-center gap-1.5 rounded-xl bg-[#FFF1E6] px-2.5 py-1 font-semibold text-[#9A3412]">
                <BookMarked className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{classSectionLabel}</span>
              </span>
            ) : null}

            {student?.roll_no ? (
              <span className="inline-flex items-center rounded-xl border border-[#EAE4DA] bg-white px-2.5 py-1 font-medium text-[#1E293B] tabular-nums">
                Roll No. {student.roll_no}
              </span>
            ) : null}

            {student?.admission_no ? (
              <span className="inline-flex items-center rounded-xl border border-[#EAE4DA] bg-white px-2.5 py-1 font-mono text-[11px] text-[#64748B]">
                Adm {student.admission_no}
              </span>
            ) : null}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3 self-start lg:self-center">
          {lastSyncedIso ? (
            <span className="text-xs text-[#64748B] tabular-nums">
              Synced {formatIstDateTime(lastSyncedIso)}
            </span>
          ) : null}

          <button
            type="button"
            onClick={onRefresh}
            disabled={refreshing}
            className="inline-flex items-center gap-2 rounded-full bg-[#1E293B] px-4 py-2 text-xs font-semibold text-white shadow-xs transition hover:bg-[#334155] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1E293B] disabled:opacity-60"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${refreshing ? "animate-spin" : ""}`}
              aria-hidden="true"
            />
            <span>{refreshing ? "Refreshing..." : "Refresh"}</span>
          </button>
        </div>
      </div>
    </header>
  );
}
