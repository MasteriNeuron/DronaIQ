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
    <header className="relative overflow-hidden rounded-[24px] border border-[#D2A64A]/30 bg-gradient-to-br from-[#0A2142] via-[#10243D] to-[#1A3960] p-5 text-white shadow-md sm:p-6">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <div className="min-w-0 space-y-2.5">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-[#D2A64A]/40 bg-[#D2A64A]/15 px-3 py-1 font-semibold text-[#F6E1AD]">
              <CalendarDays className="h-3.5 w-3.5 text-[#D2A64A]" aria-hidden="true" />
              <span>{formatIstDate(getIstTodayYmd())}</span>
            </span>

            {identity.schoolName ? (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/10 px-3 py-1 font-medium text-white/90">
                <GraduationCap className="h-3.5 w-3.5 text-[#D2A64A]" aria-hidden="true" />
                <span className="truncate">{identity.schoolName}</span>
              </span>
            ) : null}

            {identity.academicSessionName ? (
              <span className="inline-flex items-center rounded-full border border-white/15 bg-white/10 px-3 py-1 font-semibold text-white/90">
                Session {identity.academicSessionName}
              </span>
            ) : null}
          </div>

          <div>
            <h1 className="font-sans text-2xl font-bold tracking-tight text-white sm:text-[1.75rem]">
              {displayName ? `${greeting}, ${displayName}` : `${greeting}`}
            </h1>
            <p className="mt-1 text-sm text-slate-200/85">
              DronaIQ Student Workspace — your daily classes, upcoming assignments, exams, and academic progress.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 pt-0.5 text-xs">
            {classSectionLabel ? (
              <span className="inline-flex items-center gap-1.5 rounded-xl border border-[#D2A64A]/40 bg-[#D2A64A]/15 px-2.5 py-1 font-semibold text-[#F6E1AD]">
                <BookMarked className="h-3.5 w-3.5 text-[#D2A64A]" aria-hidden="true" />
                <span>{classSectionLabel}</span>
              </span>
            ) : null}

            {student?.roll_no ? (
              <span className="inline-flex items-center rounded-xl border border-white/15 bg-white/10 px-2.5 py-1 font-medium text-white/90 tabular-nums">
                Roll No. {student.roll_no}
              </span>
            ) : null}

            {student?.admission_no ? (
              <span className="inline-flex items-center rounded-xl border border-white/15 bg-white/10 px-2.5 py-1 font-mono text-[11px] text-slate-200">
                Adm {student.admission_no}
              </span>
            ) : null}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3 self-start lg:self-center">
          {lastSyncedIso ? (
            <span className="text-xs text-slate-300 tabular-nums">
              Synced {formatIstDateTime(lastSyncedIso)}
            </span>
          ) : null}

          <button
            type="button"
            onClick={onRefresh}
            disabled={refreshing}
            className="inline-flex items-center gap-2 rounded-full bg-gradient-to-r from-[#D2A64A] to-[#C19235] px-4 py-2 text-xs font-bold text-[#0A2142] shadow-sm transition hover:brightness-105 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#D2A64A] disabled:opacity-60"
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
