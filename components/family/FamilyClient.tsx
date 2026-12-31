"use client";

import "./family.css";
import { useChildren } from "./Child";
import { FamilySectionNav } from "./FamilyVisuals";
import { AttendanceScreen, ExamsScreen, HomeworkScreen, OverviewScreen, TimetableScreen } from "./screens/Learning";
import { LeaveScreen, ProfileScreen, RequestsScreen } from "./screens/Requests";
import { StaffLeaveScreen } from "./screens/StaffLeave";

import { FAMILY_SECTIONS, isFamilySection, type FamilySection } from "./sections";
export { FAMILY_SECTIONS, isFamilySection };
export type { FamilySection };

/** One client for every parent and student section: the children come from the server's own list, never from this page. */
export function FamilyClient({ role, section }: { role: "parent" | "student"; section: FamilySection }) {
  const state = useChildren();
  const shellClass = role === "parent" ? "fam-shell fam-shell-parent" : "fam-shell fam-shell-student";

  const content = (() => {
    switch (section) {
      case "overview": return <OverviewScreen state={state} role={role} />;
      case "timetable": return <TimetableScreen state={state} />;
      case "attendance": return <AttendanceScreen state={state} role={role} />;
      case "exams": return <ExamsScreen state={state} role={role} />;
      case "homework": return <HomeworkScreen state={state} />;
      case "leave": return <LeaveScreen state={state} role={role} />;
      case "requests": return <RequestsScreen state={state} />;
      case "profile": return <ProfileScreen state={state} role={role} />;
    }
  })();

  return (
    <div className={shellClass}>
      <FamilySectionNav role={role} activeSection={section} childId={state.child?.student_id} />
      {content}
    </div>
  );
}

export { StaffLeaveScreen };
