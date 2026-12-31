"use client";

import { AttendanceScreen, ClassesScreen, useClasses } from "./screens/Classes";
import { HomeworkScreen, LeaveScreen, LessonPlansScreen, MarksScreen, PlanReviewScreen, TimetableScreen } from "./screens/Work";

import { TEACHER_SECTIONS, isTeacherSection, type TeacherSection } from "./sections";
export { TEACHER_SECTIONS, isTeacherSection };
export type { TeacherSection };

/** One client for every teacher section: classes come from the server's list of this teacher's own assignments. */
export function TeacherClient({ section }: { section: TeacherSection }) {
  const state = useClasses();
  switch (section) {
    case "classes": return <ClassesScreen state={state} />;
    case "attendance": return <AttendanceScreen state={state} />;
    case "timetable": return <TimetableScreen />;
    case "homework": return <HomeworkScreen state={state} />;
    case "marks": return <MarksScreen />;
    case "lesson-plans": return <LessonPlansScreen state={state} />;
    case "leave": return <LeaveScreen state={state} />;
  }
}
export { PlanReviewScreen };
