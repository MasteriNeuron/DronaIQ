import { Building2, CalendarDays, RefreshCw } from "lucide-react";
import { formatIstDateTime, getIstGreeting, getIstTodayYmd } from "@/lib/portal/format";
import type { TeacherPortalIdentity } from "./types";

export interface TeacherHeaderProps {
  identity: TeacherPortalIdentity;
  lastSyncedIso: string | null;
  onRefresh: () => void;
  refreshing: boolean;
}

function formatTodayDisplay(): string {
  const ymd = getIstTodayYmd();
  const dt = new Date(`${ymd}T00:00:00+05:30`);
  if (Number.isNaN(dt.getTime())) return ymd;
  return dt.toLocaleDateString("en-IN", {
    weekday: "long",
    day: "2-digit",
    month: "short",
    year: "numeric",
    timeZone: "Asia/Kolkata",
  });
}

export function TeacherHeader({
  identity,
  lastSyncedIso,
  onRefresh,
  refreshing,
}: TeacherHeaderProps) {
  const greeting = getIstGreeting();
  const displayName = identity.teacherName?.trim() || null;

  return (
    <header className="rounded-[20px] border border-[#E4E8F1] bg-white px-5 py-5 shadow-xs sm:px-6">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2 text-xs text-[#64748B]">
            <span className="inline-flex items-center gap-1.5 rounded-lg bg-[#EEF3FF] px-2.5 py-1 font-medium text-[#1648C7]">
              <CalendarDays className="h-3.5 w-3.5 text-[#2563D9]" aria-hidden="true" />
              <span>{formatTodayDisplay()} (IST)</span>
            </span>

            {identity.schoolName ? (
              <span className="inline-flex items-center gap-1.5 rounded-lg border border-[#E4E8F1] bg-[#F5F6FA] px-2.5 py-1 font-medium text-[#17243D]">
                <Building2 className="h-3.5 w-3.5 text-[#2563D9]" aria-hidden="true" />
                <span className="truncate">{identity.schoolName}</span>
              </span>
            ) : null}

            {identity.academicSessionName ? (
              <span className="inline-flex items-center rounded-lg border border-[#D8E3FB] bg-[#E7F6FC] px-2.5 py-1 font-medium text-[#123FAE]">
                Session {identity.academicSessionName}
              </span>
            ) : null}
          </div>

          <h1 className="mt-3 font-sans text-xl font-bold tracking-tight text-[#17243D] sm:text-2xl">
            {displayName ? `${greeting}, ${displayName}!` : `${greeting}!`}
          </h1>
          <p className="mt-1 text-sm text-[#64748B]">
            Your classroom. Your schedule. Your day.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {lastSyncedIso ? (
            <span className="text-xs text-[#64748B] tabular-nums">
              Synced {formatIstDateTime(lastSyncedIso)}
            </span>
          ) : null}

          <button
            type="button"
            onClick={onRefresh}
            disabled={refreshing}
            className="inline-flex items-center gap-2 rounded-xl bg-[#2563D9] px-4 py-2.5 text-xs font-semibold text-white shadow-xs transition hover:bg-[#1648C7] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1648C7] disabled:opacity-60"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${refreshing ? "animate-spin" : ""}`}
              aria-hidden="true"
            />
            <span>{refreshing ? "Refreshing..." : "Refresh schedule"}</span>
          </button>
        </div>
      </div>
    </header>
  );
}
