import { notFound, redirect } from "next/navigation";
import { AccessDeniedState } from "@/components/portal/AccessDeniedState";
import { PortalShell } from "@/components/portal/PortalShell";
import { PARENT_NAV } from "@/components/portal-nav/parentNav";
import { STUDENT_NAV } from "@/components/portal-nav/studentNav";
import { getServerPortalSession, sessionCan } from "@/lib/portal/serverSession";
import { FamilyClient, StaffLeaveScreen } from "./FamilyClient";
import { isFamilySection } from "./sections";

const TITLE: Record<string, string> = { overview: "Overview", timetable: "Timetable", attendance: "Attendance", exams: "Exams and results", homework: "Homework and resources", leave: "Leave", requests: "Requests and complaints", profile: "Profile" };

/** Parent and student section pages. The role is checked here; which children are visible is decided by the server on every API call. */
export async function renderFamily(role: "parent" | "student", section: string) {
  if (!isFamilySection(section)) notFound();
  const session = await getServerPortalSession();
  if (!session) redirect(`/login?next=/portal/${role}/${section}`);
  const home = `/portal/${role}`;
  const allowed = session.role === role && sessionCan(session, "portal:read");
  return (
    <PortalShell roleLabel={role} workspaceTitle={TITLE[section] ?? "Family"} schoolName={session.schoolName} userLabel={session.email} navGroups={role === "parent" ? PARENT_NAV : STUDENT_NAV} homeHref={home}>
      {allowed ? <FamilyClient role={role} section={section} /> : <AccessDeniedState mode="forbidden" forbiddenTitle={role === "parent" ? "Parent account required" : "Student account required"} forbiddenDescription={`This page is for ${role === "parent" ? "parents and guardians linked to a child" : "students"} at the school.`} fallbackHref="/dashboard" />}
    </PortalShell>
  );
}

/** Class teachers and the school office: leave sent by parents. Scope is enforced by the server, not by this page. */
export async function renderStaffLeave(area: "principal" | "teacher") {
  const session = await getServerPortalSession();
  if (!session) redirect(`/login?next=/portal/${area}/student-leave`);
  const allowed = sessionCan(session, "attendance:mark");
  return (
    <PortalShell roleLabel={session.role.replace(/_/g, " ")} workspaceTitle="Student leave" schoolName={session.schoolName} userLabel={session.email} navGroups={[]} homeHref={`/portal/${area}`}>
      {allowed ? <StaffLeaveScreen /> : <AccessDeniedState mode="forbidden" forbiddenTitle="Staff access required" forbiddenDescription="Student leave is reviewed by class teachers and the school office." fallbackHref="/dashboard" />}
    </PortalShell>
  );
}
