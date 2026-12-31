"use client";

import { AttendanceScreen, ClassesScreen, useClasses } from "./screens/Classes";
import { HomeworkScreen, LeaveScreen, LessonPlansScreen, MarksScreen, PlanReviewScreen, TimetableScreen } from "./screens/Work";

export const TEACHER_SECTIONS = ["classes", "attendance", "timetable", "homework", "marks", "lesson-plans", "leave"] as const;
export type TeacherSection = (typeof TEACHER_SECTIONS)[number];
export const isTeacherSection = (s: string): s is TeacherSection => (TEACHER_SECTIONS as readonly string[]).includes(s);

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
