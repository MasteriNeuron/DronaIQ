import { BookOpen, CalendarCheck2, CalendarDays, CheckSquare, ClipboardList, FileText, GraduationCap, LayoutDashboard, Library, Mail, UserRound } from "lucide-react";
import type { PortalNavGroup } from "@/components/portal/PortalShell";

/** The student workspace navigation, shared by the dashboard and the section pages. */
export const STUDENT_NAV: readonly PortalNavGroup[] = [
  { group: "Study Space", items: [
    { label: "Learning Home", href: "/portal/student", icon: <LayoutDashboard className="h-4 w-4" /> },
    { label: "Timetable", href: "/portal/student/timetable", icon: <BookOpen className="h-4 w-4" /> },
    { label: "Attendance", href: "/portal/student/attendance", icon: <CalendarCheck2 className="h-4 w-4" /> },
    { label: "Homework & Resources", href: "/portal/student/homework", icon: <CheckSquare className="h-4 w-4" /> },
  ] },
  { group: "Progress & School", items: [
    { label: "Exams & Results", href: "/portal/student/exams", icon: <GraduationCap className="h-4 w-4" /> },
    { label: "Library", href: "/portal/library", icon: <Library className="h-4 w-4" /> },
    { label: "Documents", href: "/portal/documents", icon: <FileText className="h-4 w-4" /> },
    { label: "Leave", href: "/portal/student/leave", icon: <CalendarDays className="h-4 w-4" /> },
    { label: "Requests", href: "/portal/student/requests", icon: <ClipboardList className="h-4 w-4" /> },
    { label: "Notices & Calendar", href: "/portal/student#notices", icon: <Mail className="h-4 w-4" /> },
    { label: "My Profile", href: "/portal/student/profile", icon: <UserRound className="h-4 w-4" /> },
  ] },
];
