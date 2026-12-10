import { BookOpen, Bot, Newspaper, Brain, ClipboardList, Compass, FileCheck, Globe, GraduationCap, HelpCircle, Landmark, LayoutDashboard, LifeBuoy, Lock, Radar, Receipt, Route, Sparkles, UserCheck, UserPlus, Users, Wallet, type LucideIcon } from "lucide-react";

/**
 * The marketing menu content as plain data. It lives outside any "use client" file so the server-rendered header and the client
 * mega-menu can both import it: a value imported from a client module arrives on the server as a reference, not as the array itself.
 */
export type NavItem = {
  href: string;
  label: string;
  desc: string;
  icon: LucideIcon;
  badge?: string;
};

export const PLATFORM_WORKSPACES: NavItem[] = [
  { href: "/platform/role-portals", label: "4 Role Portals", desc: "Principal, Teacher, Parent & Student workspaces.", icon: LayoutDashboard },
  { href: "/platform/school-ai-companion", label: "School AI Companion", desc: "School-named EN / हिन्दी assistant grounded in docs.", icon: Bot, badge: "AI" },
  { href: "/platform/institutional-ai", label: "Institutional AI Workspace", desc: "Ask plain English or Hindi questions, morning briefs & approvals.", icon: Brain },
  { href: "/platform/ops-intelligence", label: "Ops Early-Warning", desc: "Seven-domain daily scans across campus & finance.", icon: Radar },
];

export const PLATFORM_CORE: NavItem[] = [
  { href: "/platform/admission-management", label: "Admissions & Enrolment", desc: "Enquiries to one-click student & family creation.", icon: UserPlus },
  { href: "/platform/homework-and-academic-intel", label: "Academics & Homework", desc: "Attendance, timetables, homework & CCE exams.", icon: GraduationCap },
  { href: "/platform/fee-management", label: "ClearPay Fees & Accounts", desc: "UPI fee collection, receipts & TallyPrime ledger.", icon: Wallet },
  { href: "/platform/hr-and-payroll", label: "HR, Payroll & Campus Ops", desc: "PF/ESI payroll, gate passes, library & infirmary.", icon: Users },
];

export const SOLUTIONS_NAV: NavItem[] = [
  { href: "/solutions/principals", label: "For Principals", desc: "Morning command pulse, plain Q&A & approvals.", icon: UserCheck },
  { href: "/solutions/administrators", label: "For Administrators", desc: "Admissions, SIS, gates & compliance in one desk.", icon: ClipboardList },
  { href: "/solutions/teachers", label: "For Teachers", desc: "60-second attendance, homework & mark entry.", icon: GraduationCap },
  { href: "/solutions/accounts-teams", label: "For Accounts Teams", desc: "UPI reconciliation, double-entry & Tally XML.", icon: Receipt },
  { href: "/solutions/parents", label: "For Parents", desc: "ClearPay fees, notices, transport & AI help.", icon: Users },
  { href: "/solutions/students", label: "For Students", desc: "Timetable, tasks, houses & A4 report cards.", icon: BookOpen },
  { href: "/solutions/school-trusts", label: "For School Trusts", desc: "Standardised governance across group schools.", icon: Landmark },
];

export const WEBSITES_NAV: NavItem[] = [
  { href: "/demo/school", label: "DronaIQ Aurora Demo", desc: "Flagship editorial campus & admissions site.", icon: Sparkles, badge: "Flagship" },
  { href: "/websites/school-website-builder", label: "Website & Admissions CMS", desc: "Publish notices, galleries & forms in-house.", icon: Globe },
  { href: "/websites/themes", label: "Classic 5 Themes", desc: "Compare Evergreen, Royal Ivory, Gurukul, Linear & Scholar.", icon: Landmark },
  { href: "/websites/cbse-disclosure-websites", label: "CBSE Appendix IX", desc: "Mandatory disclosure with document expiry alerts.", icon: FileCheck },
  { href: "/platform/school-magazine-studio", label: "Magazine & Social Studio", desc: "School magazine, newsletters and social pages.", icon: Newspaper, badge: "Add-on" },
];

export const PHILOSOPHY_NAV: NavItem[] = [
  { href: "/philosophy/indian-educational-heritage", label: "Indian Educational Heritage", desc: "Three thousand years of learning.", icon: BookOpen },
  { href: "/philosophy/guru-shishya-tradition", label: "Guru-Shishya Tradition", desc: "The teacher at the centre.", icon: Users },
  { href: "/company/our-approach", label: "Our Approach", desc: "How we build, and what we promise.", icon: Compass },
  { href: "/philosophy/the-future-of-education", label: "The Future of Education", desc: "AI that serves the teacher.", icon: Sparkles },
];

export const RESOURCES_NAV: NavItem[] = [
  { href: "/resources/product-tour", label: "Product Tour", desc: "Interactive walkthrough of the OS.", icon: Route },
  { href: "/resources/guides", label: "Guides", desc: "Practical guides for school leaders.", icon: BookOpen },
  { href: "/resources/cbse-disclosure-guide", label: "CBSE Disclosure Guide", desc: "Keep Appendix IX current.", icon: FileCheck },
  { href: "/resources/dpdp-privacy-guide", label: "Privacy Guide", desc: "Children's data and consent.", icon: Lock },
  { href: "/resources/school-fee-collection-upi", label: "Fee Collection by UPI", desc: "Instalments, concessions, receipts.", icon: Wallet },
  { href: "/resources/cbse-affiliation-checklist", label: "CBSE Affiliation Checklist", desc: "Certificates, staffing, website.", icon: ClipboardList },
  { href: "/faq", label: "FAQs", desc: "Answers to common questions.", icon: HelpCircle },
  { href: "/resources/help-centre", label: "Help Centre", desc: "How to reach us.", icon: LifeBuoy },
];
