export const TEACHER_SECTIONS = ["classes", "attendance", "timetable", "homework", "marks", "lesson-plans", "leave"] as const;
export type TeacherSection = (typeof TEACHER_SECTIONS)[number];
export const isTeacherSection = (s: string): s is TeacherSection => (TEACHER_SECTIONS as readonly string[]).includes(s);
