import { describe, expect, it } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { API_PATHS } from "@/components/teacher/api";
import { TeacherClient, TEACHER_SECTIONS, PlanReviewScreen, isTeacherSection } from "@/components/teacher/TeacherClient";
import { TEACHER_NAV } from "@/components/portal-nav/teacherNav";
import { PRINCIPAL_NAV } from "@/components/portal-nav/principalNav";
import { checkLessonDraft, checkMarkDraft, checkStaffLeave, marksProgress, numOrNull, rollCallSummary, startingRollCall } from "@/lib/modules/teacher/ui-logic";

const root = process.cwd();

describe("teacher ui-logic", () => {
  it("starts a roll call from what was marked, else present, else excused for approved leave", () => {
    const r = startingRollCall([{ student_id: "a", attendance_today: "late", on_approved_leave: false }, { student_id: "b", attendance_today: null, on_approved_leave: true }, { student_id: "c", attendance_today: null, on_approved_leave: false }, { student_id: "d", attendance_today: "weird", on_approved_leave: false }]);
    expect(r).toEqual({ a: "late", b: "excused", c: "present", d: "present" });
    expect(rollCallSummary(r)).toMatchObject({ present: 2, late: 1, excused: 1, absent: 0 });
  });
  it("checks a lesson plan form like the database does", () => {
    const ok = { section_id: "s", subject_id: "x", plan_date: "2026-12-23", period_no: "2", title: "Fractions", objectives: "Add fractions" };
    expect(checkLessonDraft(ok, "2026-12-22").ok).toBe(true);
    expect(checkLessonDraft({ ...ok, plan_date: "2026-10-01" }, "2026-12-22").errors.plan_date).toBeTruthy();
    expect(checkLessonDraft({ ...ok, plan_date: "2027-09-01" }, "2026-12-22").errors.plan_date).toBeTruthy();
    expect(checkLessonDraft({ ...ok, period_no: "13" }, "2026-12-22").errors.period_no).toBeTruthy();
    expect(checkLessonDraft({ ...ok, title: " ", objectives: "" }, "2026-12-22").errors).toMatchObject({ title: expect.any(String), objectives: expect.any(String) });
    expect(checkLessonDraft({ ...ok, section_id: "", subject_id: "" }, "2026-12-22").ok).toBe(false);
  });
  it("checks marks against the limits; an absent student needs none", () => {
    const cap = { theory: 80, internal: 20 };
    expect(checkMarkDraft({ theory: "75", internal: "18", flag: "present" }, cap).ok).toBe(true);
    expect(checkMarkDraft({ theory: "81", internal: "", flag: "present" }, cap).ok).toBe(false);
    expect(checkMarkDraft({ theory: "-1", internal: "", flag: "present" }, cap).ok).toBe(false);
    expect(checkMarkDraft({ theory: "abc", internal: "", flag: "present" }, cap).ok).toBe(false);
    expect(checkMarkDraft({ theory: "999", internal: "", flag: "absent" }, cap).ok).toBe(true);
    expect(numOrNull(" ")).toBeNull(); expect(numOrNull("7.5")).toBe(7.5);
    expect(marksProgress({ students: 0, entered: 0 })).toBe(0); expect(marksProgress({ students: 4, entered: 3 })).toBe(75); expect(marksProgress({ students: 2, entered: 5 })).toBe(100);
  });
  it("checks a staff leave form", () => {
    const ok = { leave_type: "cl", starts_on: "2026-12-23", ends_on: "2026-12-24", half: false, reason: "Family event" };
    expect(checkStaffLeave(ok).ok).toBe(true);
    expect(checkStaffLeave({ ...ok, ends_on: "2026-12-20" }).errors.ends_on).toBeTruthy();
    expect(checkStaffLeave({ ...ok, half: true }).errors.ends_on).toBeTruthy();
    expect(checkStaffLeave({ ...ok, leave_type: "zz", reason: "" }).errors).toMatchObject({ leave_type: expect.any(String), reason: expect.any(String) });
  });
});

describe("every screen call has a server route", () => {
  const exportsMethod = (file: string, method: string) => new RegExp(`export\\s+(?:const|async function|function)\\s+${method}\\b`).test(readFileSync(file, "utf8"));
  it.each(API_PATHS.map((p) => [p.method, p.path] as const))("%s %s", (method, p) => {
    const segs = p.split("/").filter(Boolean);
    const dir = segs.map((s, i) => (s === "ID" ? (segs[i - 1] === "classes" ? "[sectionId]" : segs[i - 1] === "schedules" ? "[scheduleId]" : "[id]") : s));
    const file = path.join(root, "app", ...dir, "route.ts");
    expect(existsSync(file), `${file} is missing`).toBe(true);
    expect(exportsMethod(file, method), `${method} is not exported by ${file}`).toBe(true);
  });
  it("teacher routes take the person from the session and no route accepts a tenant or staff id from the client", () => {
    const walk = (d: string): string[] => readdirSync(d).flatMap((n) => (statSync(path.join(d, n)).isDirectory() ? walk(path.join(d, n)) : n === "route.ts" ? [path.join(d, n)] : []));
    for (const f of walk(path.join(root, "app/api/v1/teacher"))) { const src = readFileSync(f, "utf8"); expect(src, f).toMatch(/tenantRoute/); expect(src, f).not.toMatch(/tenant_id|x-tenant|staff_id/); }
  });
});

describe("navigation and pages", () => {
  const hrefs = (nav: readonly { items: readonly { href: string }[] }[]) => nav.flatMap((g) => g.items.map((i) => i.href.split("#")[0]!));
  const pageExists = (href: string) => {
    const dyn = (dir: string, rest: string[]): boolean => {
      const catchAll = readdirSync(dir).some((d) => /^\[\[\.\.\.[^\]]+\]\]$/.test(d) && existsSync(path.join(dir, d, "page.tsx")));
      if (rest.length === 0) return existsSync(path.join(dir, "page.tsx")) || catchAll;
      if (catchAll) return true;
      const [h0, ...t] = rest;
      if (existsSync(path.join(dir, h0!)) && statSync(path.join(dir, h0!)).isDirectory() && dyn(path.join(dir, h0!), t)) return true;
      return readdirSync(dir).some((d) => /^\[[^.\]]+\]$/.test(d) && dyn(path.join(dir, d), t));
    };
    return dyn(path.join(root, "app"), href.replace(/^\//, "").split("/"));
  };
  it("every teacher section is in the menu and has a page; unknown sections are not served", () => {
    for (const s of TEACHER_SECTIONS) expect(hrefs(TEACHER_NAV), s).toContain(`/portal/teacher/${s}`);
    expect(isTeacherSection("fees")).toBe(false); expect(isTeacherSection("../x")).toBe(false);
  });
  it("every portal link in the teacher and principal menus points at a page that exists", () => {
    for (const href of [...hrefs(TEACHER_NAV), ...hrefs(PRINCIPAL_NAV)].filter((x) => x.startsWith("/portal/"))) expect(pageExists(href), href).toBe(true);
    expect(hrefs(PRINCIPAL_NAV)).toContain("/portal/principal/lesson-plans");
  });
});

describe("screens render", () => {
  it.each(TEACHER_SECTIONS.map((s) => [s] as const))("%s shows a loading state with no inline styles", (section) => {
    const html = renderToStaticMarkup(h(TeacherClient, { section }));
    expect(html).toMatch(/aria-busy="true"|Loading/);
    expect(html).not.toMatch(/\sstyle=/);
  });
  it("the lesson plan review screen renders", () => {
    const html = renderToStaticMarkup(h(PlanReviewScreen));
    expect(html).toMatch(/Lesson plans/); expect(html).not.toMatch(/\sstyle=/);
  });
  it("no teacher component sets inline styles", () => {
    const walk = (d: string): string[] => readdirSync(d).flatMap((n) => (statSync(path.join(d, n)).isDirectory() ? walk(path.join(d, n)) : /\.tsx$/.test(n) ? [path.join(d, n)] : []));
    for (const f of walk(path.join(root, "components/teacher"))) expect(readFileSync(f, "utf8"), f).not.toMatch(/\sstyle=\{/);
  });
});
