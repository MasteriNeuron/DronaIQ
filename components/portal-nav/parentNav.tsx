import { BookOpen, ClipboardList, Library, CalendarDays, UserRound, Clock, Bus, FileText, CalendarCheck2, GraduationCap, IndianRupee, LayoutDashboard, Megaphone, ReceiptIndianRupee, Settings2 } from "lucide-react";
import type { PortalNavGroup } from "@/components/portal/PortalShell";

/** The parent workspace navigation, shared by the dashboard and the fee pages. */
export const PARENT_NAV: readonly PortalNavGroup[] = [
  {
    group: "Family Overview",
    items: [
      { label: "Parent Portal", href: "/portal/parent", icon: <LayoutDashboard className="h-4 w-4" /> },
      { label: "Attendance", href: "/portal/parent/attendance", icon: <CalendarCheck2 className="h-4 w-4" /> },
      { label: "Timetable", href: "/portal/parent/timetable", icon: <Clock className="h-4 w-4" /> },
      { label: "Exams & Report Cards", href: "/portal/parent/exams", icon: <GraduationCap className="h-4 w-4" /> },
    ],
  },
  {
    group: "Daily Updates",
    items: [
      { label: "Homework & Resources", href: "/portal/parent/homework", icon: <BookOpen className="h-4 w-4" /> },
      { label: "Leave", href: "/portal/parent/leave", icon: <CalendarDays className="h-4 w-4" /> },
      { label: "Requests & Complaints", href: "/portal/parent/requests", icon: <ClipboardList className="h-4 w-4" /> },
      { label: "Library", href: "/portal/library", icon: <Library className="h-4 w-4" /> },
      { label: "Child Profile", href: "/portal/parent/profile", icon: <UserRound className="h-4 w-4" /> },
      { label: "Fees & Payments", href: "/portal/parent/fees", icon: <IndianRupee className="h-4 w-4" /> },
      { label: "My Documents", href: "/portal/documents", icon: <FileText className="h-4 w-4" /> },
      { label: "School Transport", href: "/portal/parent/transport", icon: <Bus className="h-4 w-4" /> },
      { label: "Payments & Messages", href: "/portal/parent#payments-messages", icon: <ReceiptIndianRupee className="h-4 w-4" /> },
      { label: "School Circulars", href: "/portal/parent#circulars", icon: <Megaphone className="h-4 w-4" /> },
      { label: "Communication Preferences", href: "/portal/parent/preferences", icon: <Settings2 className="h-4 w-4" /> },
    ],
  },
];
