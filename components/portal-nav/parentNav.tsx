import { BookOpen, Bus, FileText, CalendarCheck2, GraduationCap, IndianRupee, LayoutDashboard, Megaphone, ReceiptIndianRupee, Settings2 } from "lucide-react";
import type { PortalNavGroup } from "@/components/portal/PortalShell";

/** The parent workspace navigation, shared by the dashboard and the fee pages. */
export const PARENT_NAV: readonly PortalNavGroup[] = [
  {
    group: "Family Overview",
    items: [
      { label: "Parent Portal", href: "/portal/parent", icon: <LayoutDashboard className="h-4 w-4" /> },
      { label: "Attendance & Fees", href: "/portal/parent#attendance-fees", icon: <CalendarCheck2 className="h-4 w-4" /> },
      { label: "Report Cards", href: "/portal/parent#academics", icon: <GraduationCap className="h-4 w-4" /> },
    ],
  },
  {
    group: "Daily Updates",
    items: [
      { label: "Homework & Exams", href: "/portal/parent#homework-exams", icon: <BookOpen className="h-4 w-4" /> },
      { label: "Fees & Payments", href: "/portal/parent/fees", icon: <IndianRupee className="h-4 w-4" /> },
      { label: "My Documents", href: "/portal/documents", icon: <FileText className="h-4 w-4" /> },
      { label: "School Transport", href: "/portal/parent/transport", icon: <Bus className="h-4 w-4" /> },
      { label: "Payments & Messages", href: "/portal/parent#payments-messages", icon: <ReceiptIndianRupee className="h-4 w-4" /> },
      { label: "School Circulars", href: "/portal/parent#circulars", icon: <Megaphone className="h-4 w-4" /> },
      { label: "Communication Preferences", href: "/portal/parent/preferences", icon: <Settings2 className="h-4 w-4" /> },
    ],
  },
];
