import { BookOpen, DoorOpen, CalendarCheck2, CalendarDays, ClipboardList, FileText, GraduationCap, LayoutDashboard, Megaphone, MessageSquare, NotebookPen, Users } from "lucide-react";
import type { PortalNavGroup } from "@/components/portal/PortalShell";

/** The teacher workspace navigation, shared by the dashboard and the section pages. */
export const TEACHER_NAV: readonly PortalNavGroup[] = [
  { group: "Daily Companion", items: [
    { label: "Teacher Workspace", href: "/portal/teacher", icon: <LayoutDashboard className="h-4 w-4" /> },
    { label: "My Timetable", href: "/portal/teacher/timetable", icon: <CalendarDays className="h-4 w-4" /> },
    { label: "Attendance", href: "/portal/teacher/attendance", icon: <CalendarCheck2 className="h-4 w-4" /> },
    { label: "My Classes & Students", href: "/portal/teacher/classes", icon: <Users className="h-4 w-4" /> },
    { label: "My Visitors", href: "/portal/reception/my-visitors", icon: <DoorOpen className="h-4 w-4" /> },
  ] },
  { group: "Classroom & Parents", items: [
    { label: "Homework", href: "/portal/teacher/homework", icon: <ClipboardList className="h-4 w-4" /> },
    { label: "Lesson Plans", href: "/portal/teacher/lesson-plans", icon: <NotebookPen className="h-4 w-4" /> },
    { label: "Exam Marks", href: "/portal/teacher/marks", icon: <GraduationCap className="h-4 w-4" /> },
    { label: "Student Leave", href: "/portal/teacher/student-leave", icon: <BookOpen className="h-4 w-4" /> },
    { label: "Parent Messages", href: "/portal/teacher#messages", icon: <MessageSquare className="h-4 w-4" /> },
    { label: "School Notices", href: "/portal/teacher#notices", icon: <Megaphone className="h-4 w-4" /> },
    { label: "My Leave", href: "/portal/teacher/leave", icon: <FileText className="h-4 w-4" /> },
  ] },
];
