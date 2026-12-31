import { Activity, FileText, Boxes, Briefcase, Package, BookOpen, Globe, Users, Building2, Bus, Sparkles, ClipboardCheck, FileSpreadsheet, GraduationCap, IndianRupee, LayoutDashboard, Megaphone, ReceiptIndianRupee, Settings2, ShieldCheck, UserPlus, Bot } from "lucide-react";
import type { PortalNavGroup } from "@/components/portal/PortalShell";

/** The principal workspace navigation, shared by the dashboard and the pages under it. Only office roles reach these pages. */
export const PRINCIPAL_NAV: readonly PortalNavGroup[] = [
  {
    group: "Overview",
    items: [
      { label: "Command Centre", href: "/portal/principal", icon: <LayoutDashboard className="h-4 w-4" /> },
      { label: "Admin Console", href: "/dashboard", icon: <Building2 className="h-4 w-4" /> },
      { label: "Your Website", href: "/dashboard/website", icon: <Globe className="h-4 w-4" /> },
    ],
  },
  {
    group: "School Operations",
    items: [
      { label: "Students & Staff", href: "/dashboard/people", icon: <Users className="h-4 w-4" /> },
      { label: "Admissions", href: "/dashboard/admissions", icon: <UserPlus className="h-4 w-4" /> },
      { label: "Fee Management", href: "/dashboard/fees", icon: <IndianRupee className="h-4 w-4" /> },
      { label: "Compliance & DPDP", href: "/dashboard/compliance", icon: <ShieldCheck className="h-4 w-4" /> },
      { label: "Aira assistant", href: "/portal/principal/aira", icon: <Bot className="h-4 w-4" /> },
      { label: "AI Knowledge Base", href: "/portal/principal/knowledge", icon: <BookOpen className="h-4 w-4" /> },
      { label: "Campus Operations", href: "/portal/principal/operations", icon: <Activity className="h-4 w-4" /> },
      { label: "Inventory", href: "/portal/principal/inventory", icon: <Boxes className="h-4 w-4" /> },
      { label: "Lesson plans", href: "/portal/principal/lesson-plans", icon: <ClipboardCheck className="h-4 w-4" /> },
      { label: "Student leave", href: "/portal/principal/student-leave", icon: <ClipboardCheck className="h-4 w-4" /> },
      { label: "Reception desk", href: "/portal/reception", icon: <UserPlus className="h-4 w-4" /> },
      { label: "Visitor history", href: "/portal/reception/visitors", icon: <Users className="h-4 w-4" /> },
      { label: "Student pickup", href: "/portal/reception/pickup", icon: <GraduationCap className="h-4 w-4" /> },
      { label: "Emergency list", href: "/portal/reception/emergency", icon: <ShieldCheck className="h-4 w-4" /> },
      { label: "Library", href: "/portal/principal/library", icon: <BookOpen className="h-4 w-4" /> },
      { label: "Procurement", href: "/portal/principal/procurement", icon: <Briefcase className="h-4 w-4" /> },
      { label: "Fixed assets", href: "/portal/principal/assets", icon: <Package className="h-4 w-4" /> },
      { label: "Transport", href: "/portal/principal/transport", icon: <Bus className="h-4 w-4" /> },
      { label: "Documents & Certificates", href: "/portal/principal/documents", icon: <FileText className="h-4 w-4" /> },
      { label: "Communications", href: "/portal/principal/comms", icon: <Megaphone className="h-4 w-4" /> },
      { label: "Message centre", href: "/portal/principal/comms/platform", icon: <Megaphone className="h-4 w-4" /> },
      { label: "AI Workspace", href: "/portal/principal/ai", icon: <Sparkles className="h-4 w-4" /> },
    ],
  },
  {
    group: "Leadership Sections",
    items: [
      { label: "Action Queue", href: "/portal/principal#action-queue", icon: <ClipboardCheck className="h-4 w-4" /> },
      { label: "Academics Snapshot", href: "/portal/principal#academics-snapshot", icon: <GraduationCap className="h-4 w-4" /> },
      { label: "MIS CSV Exports", href: "/portal/principal#mis-exports", icon: <FileSpreadsheet className="h-4 w-4" /> },
      { label: "Circulars & Notices", href: "/portal/principal#recent-notices", icon: <Megaphone className="h-4 w-4" /> },
    ],
  },
  {
    group: "Platform",
    items: [
      { label: "Integrations", href: "/dashboard/integrations", icon: <Settings2 className="h-4 w-4" /> },
      { label: "Plan & Billing", href: "/portal/principal/billing", icon: <ReceiptIndianRupee className="h-4 w-4" /> },
    ],
  },
];
