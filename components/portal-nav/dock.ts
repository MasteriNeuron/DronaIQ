import { Award, BookOpen, CalendarDays, CheckSquare, ClipboardList, Home, IndianRupee, Megaphone, MessageSquare, Users } from "lucide-react";
import type { DockItem } from "@/components/nav/DronaDock";

/**
 * The four tabs of the phone dock in each role portal, keyed by the portal's home. They are the things each person opens most:
 * a principal their people, fees and circulars; a teacher today's classes, homework and parent messages; a student classes,
 * tasks and results; a parent fees, results and circulars. Everything else in the portal is under "More".
 */
export const PORTAL_DOCK: Readonly<Record<string, readonly DockItem[]>> = {
  "/portal/principal": [
    { href: "/portal/principal", label: "Home", Icon: Home },
    { href: "/dashboard/people", label: "People", Icon: Users },
    { href: "/dashboard/fees", label: "Fees", Icon: IndianRupee },
    { href: "/portal/principal/comms", label: "Circulars", Icon: Megaphone },
  ],
  "/portal/teacher": [
    { href: "/portal/teacher", label: "Home", Icon: Home },
    { href: "/portal/teacher#schedule", label: "Schedule", Icon: CalendarDays },
    { href: "/portal/teacher#homework", label: "Homework", Icon: ClipboardList },
    { href: "/portal/teacher#messages", label: "Messages", Icon: MessageSquare },
  ],
  "/portal/student": [
    { href: "/portal/student", label: "Home", Icon: Home },
    { href: "/portal/student#timetable", label: "Classes", Icon: BookOpen },
    { href: "/portal/student#homework", label: "Tasks", Icon: CheckSquare },
    { href: "/portal/student#results", label: "Results", Icon: Award },
  ],
  "/portal/parent": [
    { href: "/portal/parent", label: "Home", Icon: Home },
    { href: "/portal/parent/fees", label: "Fees", Icon: IndianRupee },
    { href: "/portal/parent#academics", label: "Results", Icon: Award },
    { href: "/portal/parent#circulars", label: "Circulars", Icon: Megaphone },
  ],
};
