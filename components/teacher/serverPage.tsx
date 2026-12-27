import { notFound, redirect } from "next/navigation";
import { AccessDeniedState } from "@/components/portal/AccessDeniedState";
import { PortalShell } from "@/components/portal/PortalShell";
import { TEACHER_NAV } from "@/components/portal-nav/teacherNav";
import { PRINCIPAL_NAV } from "@/components/portal-nav/principalNav";
import { getServerPortalSession, sessionCan } from "@/lib/portal/serverSession";
import { PlanReviewScreen, TeacherClient } from "./TeacherClient";
import { isTeacherSection } from "./sections";

const TITLE: Record<string, string> = { classes: "My classes", attendance: "Attendance", timetable: "My timetable", homework: "Homework", marks: "Exam marks", "lesson-plans": "Lesson plans", leave: "My leave" };

/** Teacher section pages. The role is checked here; classes, students and campuses are decided by the server on every API call. */
export async function renderTeacher(section: string) {
  if (!isTeacherSection(section)) notFound();
  const session = await getServerPortalSession();
  if (!session) redirect(`/login?next=/portal/teacher/${section}`);
  const allowed = session.role === "teacher" && sessionCan(session, "portal:read");
  return (
    <PortalShell roleLabel="teacher" workspaceTitle={TITLE[section] ?? "Teacher"} schoolName={session.schoolName} userLabel={session.email} navGroups={TEACHER_NAV} homeHref="/portal/teacher">
      {allowed ? <TeacherClient section={section} /> : <AccessDeniedState mode="forbidden" forbiddenTitle="Teacher account required" forbiddenDescription="This page is for teachers of the school." fallbackHref="/dashboard" />}
    </PortalShell>
  );
}

/** The school office: lesson plans waiting for review. */
export async function renderPlanReview() {
  const session = await getServerPortalSession();
  if (!session) redirect("/login?next=/portal/principal/lesson-plans");
  const allowed = sessionCan(session, "academics:manage");
  return (
    <PortalShell roleLabel={session.role.replace(/_/g, " ")} workspaceTitle="Lesson plans" schoolName={session.schoolName} userLabel={session.email} navGroups={PRINCIPAL_NAV} homeHref="/portal/principal">
      {allowed ? <PlanReviewScreen /> : <AccessDeniedState mode="forbidden" forbiddenTitle="Staff access required" forbiddenDescription="Lesson plans are reviewed by the principal and the school office." fallbackHref="/dashboard" />}
    </PortalShell>
  );
}
