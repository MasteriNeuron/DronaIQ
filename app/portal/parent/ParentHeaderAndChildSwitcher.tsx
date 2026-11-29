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
      {/* Greeting & institution context card */}
      <div className="rounded-[22px] border border-[#E4E8F1] bg-white p-5 shadow-xs sm:p-6">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="min-w-0 space-y-2">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-[#EEF3FF] px-3 py-1 font-semibold text-[#1648C7]">
                <CalendarDays className="h-3.5 w-3.5 text-[#2563D9]" aria-hidden="true" />
                <span>{formatIstDate(getIstTodayYmd())}</span>
              </span>

              {identity.schoolName ? (
                <span className="inline-flex items-center gap-1.5 rounded-full border border-[#E4E8F1] bg-[#F5F6FA] px-3 py-1 font-medium text-[#17243D]">
                  <Building2 className="h-3.5 w-3.5 text-[#2563D9]" aria-hidden="true" />
                  <span className="truncate">{identity.schoolName}</span>
                </span>
              ) : null}

              {identity.academicSessionName ? (
                <span className="inline-flex items-center rounded-full bg-[#D8E3FB]/60 px-3 py-1 font-semibold text-[#1648C7]">
                  Session {identity.academicSessionName}
                </span>
              ) : null}
            </div>

            <h1 className="font-sans text-xl font-bold tracking-tight text-[#17243D] sm:text-2xl">
              {guardianName ? `${greeting}, ${guardianName}` : greeting}
            </h1>
            <p className="text-sm text-[#64748B]">
              Parent Portal — stay connected with your child&apos;s attendance, academics, fees, and circulars.
            </p>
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
              className="inline-flex items-center gap-2 rounded-xl bg-[#1648C7] px-4 py-2.5 text-xs font-semibold text-white shadow-xs transition hover:bg-[#2563D9] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1648C7] disabled:opacity-60"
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

      {/* Prominent Child Switcher & Selected Child Identity Banner */}
      {childrenList.length > 0 && selectedChild ? (
        <div
          aria-label="Child selector"
          className="rounded-[20px] border border-[#D8E3FB] bg-[#EEF3FF]/80 p-4 sm:px-5 sm:py-4"
        >
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex min-w-0 items-center gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#1648C7] text-white shadow-xs">
                <UserCheck className="h-5 w-5" aria-hidden="true" />
              </div>
              <div className="min-w-0">
                <p className="text-[11px] font-semibold uppercase tracking-wide text-[#2563D9]">
                  {childrenList.length > 1 ? "Selected Child" : "Student Profile"}
                </p>
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <p className="font-sans text-base font-bold text-[#17243D]">
                    {selectedChild.full_name}
                  </p>
                  {selectedChild.class || selectedChild.section ? (
                    <span className="inline-flex items-center rounded-lg bg-white px-2.5 py-0.5 text-xs font-semibold text-[#1648C7] shadow-xs">
                      {[selectedChild.class, selectedChild.section]
                        .filter(Boolean)
                        .join(" · Section ")}
                    </span>
                  ) : null}
                  {activeEnrollment?.roll_no ? (
                    <span className="text-xs font-medium text-[#64748B] tabular-nums">
                      Roll No. {activeEnrollment.roll_no}
                    </span>
                  ) : null}
                  {selectedChildDetails?.admission_no ? (
                    <span className="font-mono text-[11px] text-[#64748B]">
                      Adm {selectedChildDetails.admission_no}
                    </span>
                  ) : null}
                </div>
              </div>
            </div>

            {childrenList.length > 1 ? (
              <div
                role="tablist"
                aria-label="Switch child"
                className="flex flex-wrap items-center gap-2"
              >
                <span className="mr-1 inline-flex items-center gap-1 text-xs font-medium text-[#64748B]">
                  <Users className="h-3.5 w-3.5 text-[#2563D9]" aria-hidden="true" />
                  <span>Children:</span>
                </span>
                {childrenList.map((child) => {
                  const isSelected = child.student_id === selectedChild.student_id;
                  const classShort = [child.class, child.section].filter(Boolean).join(" ");
                  return (
                    <button
                      key={child.student_id}
                      type="button"
                      role="tab"
                      aria-selected={isSelected}
                      onClick={() => onSelectChild(child.student_id)}
                      className={`rounded-xl px-3.5 py-2 text-xs font-semibold transition ${
                        isSelected
                          ? "bg-[#1648C7] text-white shadow-xs"
                          : "border border-[#D8E3FB] bg-white text-[#17243D] hover:border-[#2563D9] hover:text-[#1648C7]"
                      }`}
                    >
                      <span>{child.full_name}</span>
                      {classShort ? (
                        <span
                          className={`ml-1.5 text-[11px] font-normal ${
                            isSelected ? "text-[#D8E3FB]" : "text-[#64748B]"
                          }`}
                        >
                          ({classShort})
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
