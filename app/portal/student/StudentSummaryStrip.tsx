import { Award, BookOpenCheck, CalendarCheck2, CheckSquare } from "lucide-react";
import { StatCard } from "@/components/portal/StatCard";
import { formatPct } from "@/lib/portal/format";
import type { StudentAttendanceResponse, StudentPortalResponse } from "./types";

export interface StudentSummaryStripProps {
  primary: StudentPortalResponse;
  attendance: StudentAttendanceResponse | null;
  attendanceUnavailableReason: string | null;
}

export function StudentSummaryStrip({
  primary,
  attendance,
  attendanceUnavailableReason,
}: StudentSummaryStripProps) {
  const classesToday = primary.timetable_today.length;
  const totalHomework = primary.upcoming_homework.length;
  const submittedHomework = primary.upcoming_homework.filter((h) => h.submitted).length;
  const pendingHomework = totalHomework - submittedHomework;

  const attendanceRecord = attendance?.items[0] ?? null;
  const attendancePct = attendanceRecord?.summary.attendance_pct ?? null;
  const presentDays = attendanceRecord
    ? attendanceRecord.summary.present + attendanceRecord.summary.late
    : null;

  const latestCard = primary.latest_report_card;
  const resultHeadline =
    latestCard?.overall_pct !== null && latestCard?.overall_pct !== undefined
      ? formatPct(latestCard.overall_pct)
      : latestCard?.overall_grade ?? "—";

  return (
    <section
      aria-label="Learning and activity summary"
      className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4"
    >
      <div className="rounded-[20px] bg-[#EEF2FF]/70 p-1">
        <StatCard
          label="Today's Classes"
          value={String(classesToday)}
          icon={<BookOpenCheck className="h-4 w-4 text-[#4338CA]" />}
          accent="navy"
          subtitle={
            classesToday > 0
              ? `${classesToday} scheduled period${classesToday === 1 ? "" : "s"} today`
              : "No classes scheduled today"
          }
          className="h-full rounded-[16px] border-[#EAE4DA]"
        />
      </div>

      <div className="rounded-[20px] bg-[#FFF1E6]/80 p-1">
        <StatCard
          label="7-Day Homework"
          value={String(pendingHomework)}
          icon={<CheckSquare className="h-4 w-4 text-[#C2410C]" />}
          accent={pendingHomework > 0 ? "amber" : "green"}
          status={
            totalHomework === 0
              ? { label: "None due", variant: "neutral" }
              : pendingHomework === 0
                ? { label: "All submitted", variant: "success" }
                : { label: `${pendingHomework} pending`, variant: "warning" }
          }
          subtitle={
            totalHomework > 0
              ? `${submittedHomework} of ${totalHomework} upcoming tasks submitted`
              : "No homework due in the next 7 days"
          }
          className="h-full rounded-[16px] border-[#EAE4DA]"
        />
      </div>

      <div className="rounded-[20px] bg-[#EAF7F1]/80 p-1">
        <StatCard
          label="Monthly Attendance"
          value={attendancePct !== null ? formatPct(attendancePct) : "—"}
          icon={<CalendarCheck2 className="h-4 w-4 text-[#15803D]" />}
          accent={
            attendancePct === null
              ? "teal"
              : attendancePct >= 75
                ? "green"
                : "amber"
          }
          status={
            attendancePct === null
              ? undefined
              : attendancePct >= 75
                ? { label: "On track", variant: "success" }
                : { label: "Below 75%", variant: "warning" }
          }
          subtitle={
            attendanceUnavailableReason
              ? "Attendance summary unavailable"
              : attendanceRecord && presentDays !== null
                ? `${presentDays} present/late · ${attendanceRecord.summary.absent} absent (${attendanceRecord.month})`
                : "No daily roll-call marked this month"
          }
          className="h-full rounded-[16px] border-[#EAE4DA]"
        />
      </div>

      <div className="rounded-[20px] bg-[#FEF3C7]/60 p-1">
        <StatCard
          label="Latest Report Card"
          value={resultHeadline}
          icon={<Award className="h-4 w-4 text-[#B45309]" />}
          accent={latestCard ? "amber" : "navy"}
          status={
            latestCard?.overall_grade
              ? {
                  label: `Grade ${latestCard.overall_grade}`,
                  variant: latestCard.result_status === "compartment" ? "warning" : "success",
                }
              : undefined
          }
          subtitle={
            latestCard
              ? latestCard.result_status
                ? `Result status: ${latestCard.result_status}`
                : "Published academic assessment"
              : "No report card published yet"
          }
          className="h-full rounded-[16px] border-[#EAE4DA]"
        />
      </div>
    </section>
  );
}
