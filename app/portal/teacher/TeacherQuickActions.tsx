import Link from "next/link";
import {
  ArrowRight,
  BookOpen,
  CalendarDays,
  ClipboardCheck,
  ClipboardList,
  GraduationCap,
  MessageSquare,
} from "lucide-react";
import { SectionCard } from "@/components/portal/SectionCard";
import { StatusBadge, type StatusBadgeVariant } from "@/components/portal/StatusBadge";
import type { ExamTermItem } from "@/lib/portal/types";

export interface TeacherQuickActionsProps {
  unmarkedAttendanceCount: number;
  homeworkAwaitingGrading: number;
  unreadParentMessages: number;
  examTerms: readonly ExamTermItem[];
}

const TERM_VARIANT: Record<ExamTermItem["status"], StatusBadgeVariant> = {
  marks_entry: "warning",
  scheduled: "info",
  moderated: "info",
  published: "success",
  locked: "neutral",
  draft: "neutral",
};

const TERM_LABEL: Record<ExamTermItem["status"], string> = {
  marks_entry: "Marks entry open",
  scheduled: "Scheduled",
  moderated: "Moderated",
  published: "Published",
  locked: "Locked",
  draft: "Draft",
};

export function TeacherQuickActions({
  unmarkedAttendanceCount,
  homeworkAwaitingGrading,
  unreadParentMessages,
  examTerms,
}: TeacherQuickActionsProps) {
  const actions = [
    {
      label: "Attendance Exceptions",
      description:
        unmarkedAttendanceCount > 0
          ? `${unmarkedAttendanceCount} roll-call${unmarkedAttendanceCount === 1 ? "" : "s"} pending today`
          : "Open school attendance exceptions view",
      href: "/dashboard",
      icon: <ClipboardCheck className="h-4 w-4" />,
      highlight: unmarkedAttendanceCount > 0,
    },
    {
      label: "View Today's Schedule",
      description: "Jump to chronological period roster",
      href: "#schedule",
      icon: <CalendarDays className="h-4 w-4" />,
      highlight: false,
    },
    {
      label: "Review Homework",
      description:
        homeworkAwaitingGrading > 0
          ? `${homeworkAwaitingGrading} submission${homeworkAwaitingGrading === 1 ? "" : "s"} awaiting review`
          : "View section homework assignments",
      href: "#homework",
      icon: <ClipboardList className="h-4 w-4" />,
      highlight: homeworkAwaitingGrading > 0,
    },
    {
      label: "Parent Messages",
      description:
        unreadParentMessages > 0
          ? `${unreadParentMessages} unread parent message${unreadParentMessages === 1 ? "" : "s"}`
          : "View recent parent conversations",
      href: "#messages",
      icon: <MessageSquare className="h-4 w-4" />,
      highlight: unreadParentMessages > 0,
    },
    {
      label: "Student Details Forms",
      description: "Share a form with families, then check what they send",
      href: "/portal/teacher/student-details",
      icon: <ClipboardList className="h-4 w-4" />,
      highlight: false,
    },
    {
      label: "Assigned Sections",
      description: "Review your class & subject allocations",
      href: "#sections",
      icon: <BookOpen className="h-4 w-4" />,
      highlight: false,
    },
  ];

  const activeTerms = examTerms.slice(0, 3);

  return (
    <SectionCard
      id="quick-actions"
      title="Quick Actions & Exam Terms"
      description="Verified destinations and examination status for your classes"
      className="rounded-[18px] border-[#E4E8F1]"
    >
      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-1">
        {actions.map((item) => (
          <Link
            key={item.href + item.label}
            href={item.href}
            className={`group flex items-center justify-between gap-3 rounded-[14px] border px-3.5 py-3 transition ${
              item.highlight
                ? "border-[#F59A3A]/50 bg-[#FFF3E8]/70 hover:border-[#F59A3A]"
                : "border-[#E4E8F1] bg-white hover:border-[#2563D9] hover:bg-[#EEF3FF]/45"
            }`}
          >
            <div className="flex min-w-0 items-center gap-3">
              <div
                className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${
                  item.highlight
                    ? "bg-[#F59A3A] text-white"
                    : "bg-[#EEF3FF] text-[#1648C7] group-hover:bg-[#2563D9] group-hover:text-white"
                }`}
                aria-hidden="true"
              >
                {item.icon}
              </div>
              <div className="min-w-0">
                <p className="font-sans text-sm font-semibold text-[#17243D]">
                  {item.label}
                </p>
                <p className="truncate text-xs text-[#64748B]">{item.description}</p>
              </div>
            </div>
            <ArrowRight
              className="h-4 w-4 shrink-0 text-[#64748B] transition group-hover:translate-x-0.5 group-hover:text-[#1648C7]"
              aria-hidden="true"
            />
          </Link>
        ))}
      </div>

      {activeTerms.length > 0 ? (
        <div className="mt-5 border-t border-[#E4E8F1] pt-4">
          <div className="mb-2.5 flex items-center gap-2 text-xs font-semibold text-[#17243D]">
            <GraduationCap className="h-4 w-4 text-[#2563D9]" aria-hidden="true" />
            <span>Examination Terms (Read-only status)</span>
          </div>
          <ul className="space-y-2">
            {activeTerms.map((term) => (
              <li
                key={term.id}
                className="flex items-center justify-between gap-2 rounded-xl border border-[#E4E8F1] bg-[#F5F6FA] px-3 py-2 text-xs"
              >
                <span className="truncate font-medium text-[#17243D]">{term.name}</span>
                <StatusBadge variant={TERM_VARIANT[term.status]} showDot={false}>
                  {TERM_LABEL[term.status]}
                </StatusBadge>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </SectionCard>
  );
}
