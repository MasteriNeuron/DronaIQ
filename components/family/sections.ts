// Plain module (no "use client"): the server page calls these.
export const FAMILY_SECTIONS = ["overview", "timetable", "attendance", "exams", "homework", "leave", "requests", "profile"] as const;
export type FamilySection = (typeof FAMILY_SECTIONS)[number];
export const isFamilySection = (s: string): s is FamilySection => (FAMILY_SECTIONS as readonly string[]).includes(s);
