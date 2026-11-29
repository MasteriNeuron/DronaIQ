import {
  BookOpen,
  CalendarCheck2,
  ClipboardList,
  MessageSquare,
} from "lucide-react";
import { StatCard } from "@/components/portal/StatCard";
import type { TeacherPortalResponse } from "./types";

export interface TeacherKpiSectionProps {
  primary: TeacherPortalResponse;
  publishedHomeworkCount: number | null;
}

export function TeacherKpiSection({
  primary,
  publishedHomeworkCount,
}: TeacherKpiSectionProps) {
  const regularCount = primary.timetable_today.length;
  const subCount = primary.substitutions_today.length;
  const totalClassesToday = regularCount + subCount;

  const assignedCount = primary.assigned_sections.length;
  const classTeacherCount = primary.assigned_sections.filter((s) => s.is_class_teacher).length;
  const unmarkedCount = primary.unmarked_attendance_sections.length;

  const hwAwaiting = primary.homework_awaiting_grading;
  const unreadMessages = primary.unread_parent_messages;

  return (
    <section aria-label="Daily teaching metrics" className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
      <div className="rounded-2xl bg-[#EEF3FF]/60 p-0.5">
        <StatCard
          label="Today's Classes"
          value={String(totalClassesToday)}
          icon={<CalendarCheck2 className="h-4 w-4 text-[#1648C7]" />}
          accent="navy"
          status={
            subCount > 0
              ? { label: `+${subCount} cover`, variant: "info" }
              : undefined
          }
          subtitle={
            subCount > 0
              ? `${regularCount} regular · ${subCount} substitution`
              : `${regularCount} scheduled period${regularCount === 1 ? "" : "s"}`
          }
          className="h-full rounded-[15px] border-[#E4E8F1]"
        />
      </div>

      <div className="rounded-2xl bg-[#EEF3FF]/60 p-0.5">
        <StatCard
          label="Assigned Sections"
          value={String(assignedCount)}
          icon={<BookOpen className="h-4 w-4 text-[#1648C7]" />}
          accent="navy"
          status={
            unmarkedCount > 0
              ? { label: `${unmarkedCount} roll-call open`, variant: "warning" }
              : classTeacherCount > 0
                ? { label: "Roll-call marked", variant: "success" }
                : undefined
          }
          subtitle={
            classTeacherCount > 0
              ? `Class teacher for ${classTeacherCount} section${classTeacherCount === 1 ? "" : "s"}`
              : "Subject teaching assignments"
          }
          className="h-full rounded-[15px] border-[#E4E8F1]"
        />
      </div>

      <div className="rounded-2xl bg-[#EEF3FF]/60 p-0.5">
        <StatCard
          label="Homework to Grade"
          value={String(hwAwaiting)}
          icon={<ClipboardList className="h-4 w-4 text-[#2563D9]" />}
          accent={hwAwaiting > 0 ? "amber" : "navy"}
          status={
            hwAwaiting > 0
              ? { label: "Needs review", variant: "warning" }
              : { label: "Up to date", variant: "success" }
          }
          subtitle={
            publishedHomeworkCount !== null
              ? `${publishedHomeworkCount} published assignment${publishedHomeworkCount === 1 ? "" : "s"}`
              : "Submissions awaiting grading"
          }
          className="h-full rounded-[15px] border-[#E4E8F1]"
        />
      </div>

      <div className="rounded-2xl bg-[#EEF3FF]/60 p-0.5">
        <StatCard
          label="Parent Messages"
          value={String(unreadMessages)}
          icon={<MessageSquare className="h-4 w-4 text-[#1648C7]" />}
          accent={unreadMessages > 0 ? "amber" : "navy"}
          status={
            unreadMessages > 0
              ? { label: "Unread", variant: "warning" }
              : { label: "Caught up", variant: "neutral" }
          }
          subtitle={
            unreadMessages > 0
              ? "Active parent messages awaiting reply"
              : "No unread parent messages"
          }
          className="h-full rounded-[15px] border-[#E4E8F1]"
        />
      </div>
    </section>
  );
}
