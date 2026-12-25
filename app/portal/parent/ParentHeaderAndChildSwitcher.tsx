import { Building2, CalendarDays, RefreshCw, UserCheck, Users } from "lucide-react";
import { formatIstDate, formatIstDateTime, getIstGreeting, getIstTodayYmd } from "@/lib/portal/format";
import type {
  GuardianChildDetails,
  ParentChildOverview,
  ParentPortalIdentity,
} from "./types";

export interface ParentHeaderAndChildSwitcherProps {
  identity: ParentPortalIdentity;
  childrenList: readonly ParentChildOverview[];
  selectedChild: ParentChildOverview | null;
  selectedChildDetails: GuardianChildDetails | null;
  onSelectChild: (studentId: string) => void;
  lastSyncedIso: string | null;
  onRefresh: () => void;
  refreshing: boolean;
}

export function ParentHeaderAndChildSwitcher({
  identity,
  childrenList,
  selectedChild,
  selectedChildDetails,
  onSelectChild,
  lastSyncedIso,
  onRefresh,
  refreshing,
}: ParentHeaderAndChildSwitcherProps) {
  const greeting = getIstGreeting();
  const guardianName = identity.guardianName?.trim() || null;

  const activeEnrollment =
    selectedChildDetails?.enrollments.find((e) => e.enrollment_status === "enrolled") ??
    selectedChildDetails?.enrollments[0] ??
    null;

  return (
    <header className="space-y-4">
      {/* Executive DronaIQ Midnight Navy & Antique Gold Parent Hero */}
      <div className="relative overflow-hidden rounded-[22px] border border-[#D2A64A]/30 bg-gradient-to-br from-[#0A2142] via-[#10243D] to-[#18365C] p-5 text-white shadow-md sm:p-6">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="min-w-0 space-y-2.5">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="inline-flex items-center gap-1.5 rounded-full border border-[#D2A64A]/40 bg-[#D2A64A]/15 px-3 py-1 font-semibold text-[#F6E1AD]">
                <CalendarDays className="h-3.5 w-3.5 text-[#D2A64A]" aria-hidden="true" />
                <span>{formatIstDate(getIstTodayYmd())}</span>
              </span>

              {identity.schoolName ? (
                <span className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/10 px-3 py-1 font-medium text-white/90">
                  <Building2 className="h-3.5 w-3.5 text-[#D2A64A]" aria-hidden="true" />
                  <span className="truncate">{identity.schoolName}</span>
                </span>
              ) : null}

              {identity.academicSessionName ? (
                <span className="inline-flex items-center rounded-full border border-white/15 bg-white/10 px-3 py-1 font-semibold text-white/90">
                  Session {identity.academicSessionName}
                </span>
              ) : null}
            </div>

            <h1 className="font-sans text-xl font-bold tracking-tight text-white sm:text-2xl">
              {guardianName ? `${greeting}, ${guardianName}` : greeting}
            </h1>
            <p className="text-sm text-slate-200/85">
              DronaIQ Parent Portal — stay connected with your child&apos;s attendance, academics, fees, transport, and school circulars.
            </p>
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
              className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-[#D2A64A] to-[#C19235] px-4 py-2.5 text-xs font-bold text-[#0A2142] shadow-sm transition hover:brightness-105 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#D2A64A] disabled:opacity-60"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${refreshing ? "animate-spin" : ""}`}
                aria-hidden="true"
              />
              <span>{refreshing ? "Refreshing..." : "Refresh"}</span>
            </button>
          </div>
        </div>
      </div>

      {/* Frosted-Glass Child Switcher & Selected Child Identity Banner */}
      {childrenList.length > 0 && selectedChild ? (
        <div
          aria-label="Child selector"
          className="rounded-[20px] border border-[#10243D]/12 bg-white/80 p-4 shadow-xs backdrop-blur-md sm:px-5 sm:py-4"
        >
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex min-w-0 items-center gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#0A2142] text-[#D2A64A] shadow-xs">
                <UserCheck className="h-5 w-5" aria-hidden="true" />
              </div>
              <div className="min-w-0">
                <p className="text-[11px] font-bold uppercase tracking-wider text-[#64748B]">
                  {childrenList.length > 1 ? "Selected Child" : "Student Profile"}
                </p>
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <p className="font-sans text-base font-bold text-[#0A2142]">
                    {selectedChild.full_name}
                  </p>
                  {selectedChild.class || selectedChild.section ? (
                    <span className="inline-flex items-center rounded-lg border border-[#10243D]/10 bg-[#F2F5F9] px-2.5 py-0.5 text-xs font-semibold text-[#10243D]">
                      {[selectedChild.class, selectedChild.section]
                        .filter(Boolean)
                        .join(" · Section ")}
                    </span>
                  ) : null}
                  {selectedChildDetails?.admission_no ? (
                    <span className="font-mono text-xs text-[#64748B]">
                      Adm {selectedChildDetails.admission_no}
                    </span>
                  ) : null}
                  {activeEnrollment?.roll_no ? (
                    <span className="text-xs text-[#64748B] tabular-nums">
                      Roll {activeEnrollment.roll_no}
                    </span>
                  ) : null}
                </div>
              </div>
            </div>

            {childrenList.length > 1 ? (
              <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Switch child">
                <Users className="h-4 w-4 text-[#64748B]" aria-hidden="true" />
                {childrenList.map((child) => {
                  const isSelected = child.student_id === selectedChild.student_id;
                  return (
                    <button
                      key={child.student_id}
                      type="button"
                      onClick={() => onSelectChild(child.student_id)}
                      aria-pressed={isSelected}
                      className={`rounded-full px-3.5 py-1.5 text-xs font-semibold transition ${
                        isSelected
                          ? "bg-[#0A2142] text-[#F6E1AD] shadow-xs"
                          : "border border-[#10243D]/15 bg-[#FAFBFD] text-[#10243D] hover:border-[#D2A64A] hover:bg-white"
                      }`}
                    >
                      {child.full_name}
                      {child.class || child.section ? (
                        <span className="ml-1.5 text-[11px] font-normal opacity-80">
                          ({[child.class, child.section].filter(Boolean).join(" ")})
                        </span>
                      ) : null}
                    </button>
                  );
                })}
              </div>
            ) : null}
          </div>
        </div>
      ) : null}
    </header>
  );
}
