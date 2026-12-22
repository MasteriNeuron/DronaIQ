import { describe, expect, it } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { API_PATHS } from "@/components/family/api";
import { FamilyClient, FAMILY_SECTIONS, StaffLeaveScreen, isFamilySection } from "@/components/family/FamilyClient";
import { pickChild } from "@/components/family/Child";
import type { Child } from "@/components/family/types";
import { PARENT_NAV } from "@/components/portal-nav/parentNav";
import { STUDENT_NAV } from "@/components/portal-nav/studentNav";
import { ApiError } from "@/lib/api/errors";
import { RpcError } from "@/lib/db/rpc";
import { createFamilyService, mapFamilyError } from "@/lib/modules/family/service";
import { addDays, checkLeaveDraft, clock, daysBetween, leadingBlanks, leaveDays, monthLabel, pctLabel, shiftMonth, timetableGrid, todayIst } from "@/lib/modules/family/ui-logic";

const root = process.cwd();
const kid = (id: string): Child => ({ student_id: id, full_name: id, admission_no: "A", class_label: "5", section: "A", relationship: "Mother", is_primary: true, campus_id: null, campus_name: null, access: { basic: true, attendance: true, timetable: true, homework: true, results: true, report_cards: true, fees: true, transport: true, communications: true } });

describe("family ui-logic", () => {
  it("works in the school's day, not the browser's", () => {
    expect(todayIst(new Date("2026-12-21T19:00:00Z"))).toBe("2026-12-22");
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(daysBetween("2026-12-01", "2026-12-22")).toBe(21);
    expect(shiftMonth("2026-01", -1)).toBe("2025-12");
    expect(monthLabel("2026-12")).toBe("December 2026");
    expect(leadingBlanks("2026-12")).toBe(1);
  });
  it("lays a timetable out by period and day and leaves gaps empty", () => {
    const g = timetableGrid([{ day_of_week: 1, period_no: 1, subject: "Maths", teacher: null, room: null }, { day_of_week: 3, period_no: 2, subject: "Art", teacher: "T", room: "R1" }]);
    expect(g.days).toEqual([1, 3]); expect(g.periods).toEqual([1, 2]);
    expect(g.cell(1, 1)?.subject).toBe("Maths"); expect(g.cell(1, 2)).toBeUndefined();
  });
  it("formats clock times and percentages without NaN", () => {
    expect(clock("09:05:00")).toBe("9:05 am"); expect(clock("13:30")).toBe("1:30 pm"); expect(clock("00:10")).toBe("12:10 am"); expect(clock(null)).toBe("");
    expect(pctLabel(null)).toBe("No data yet"); expect(pctLabel(92.5)).toBe("92.5%");
  });
  it("checks a leave form the way the database does", () => {
    const t = "2026-12-22";
    expect(checkLeaveDraft({ from: t, to: t, reason: "Fever" }, t).ok).toBe(true);
    expect(checkLeaveDraft({ from: t, to: "2026-12-20", reason: "Fever" }, t).errors.to).toMatch(/before/);
    expect(checkLeaveDraft({ from: "2026-12-01", to: "2026-12-02", reason: "Fever" }, t).errors.from).toMatch(/7 days/);
    expect(checkLeaveDraft({ from: t, to: "2027-03-01", reason: "Trip" }, t).errors.to).toMatch(/61 days/);
    expect(checkLeaveDraft({ from: t, to: t, reason: " " }, t).errors.reason).toBeTruthy();
    expect(checkLeaveDraft({ from: "", to: t, reason: "Fever" }, t).ok).toBe(false);
    expect(leaveDays({ from_date: "2026-12-22", to_date: "2026-12-24" })).toBe(3);
  });
});

describe("child choice", () => {
  const list = [kid("a"), kid("b")];
  it("uses the remembered child only if the server's own list has it", () => {
    expect(pickChild(list, "b")?.student_id).toBe("b");
    expect(pickChild(list, "someone-elses-child")?.student_id).toBe("a");
    expect(pickChild(list, null)?.student_id).toBe("a");
    expect(pickChild([], "a")).toBeNull();
  });
});

describe("every screen call has a server route", () => {
  const exportsMethod = (file: string, method: string) => new RegExp(`export\\s+(?:const|async function|function)\\s+${method}\\b`).test(readFileSync(file, "utf8"));
  it.each(API_PATHS.map((p) => [p.method, p.path] as const))("%s %s", (method, p) => {
    const segs = p.split("/").filter(Boolean).map((s) => (s === "ID" ? "[id]" : s));
    const file = path.join(root, "app", ...segs, "route.ts");
    expect(existsSync(file), `${file} is missing`).toBe(true);
    expect(exportsMethod(file, method), `${method} is not exported by ${file}`).toBe(true);
  });
  it("sends the child as a query/body value only; the routes re-check it (no route trusts a client role or tenant)", () => {
    for (const f of ["children", "overview", "timetable", "exams", "leave", "leave/review"]) {
      const src = readFileSync(path.join(root, "app/api/v1/family", f, "route.ts"), "utf8");
      expect(src).toMatch(/tenantRoute\(/);
      expect(src).not.toMatch(/tenant_id|x-tenant/);
    }
  });
});

describe("navigation and pages", () => {
  const hrefs = (nav: readonly { items: readonly { href: string }[] }[]) => nav.flatMap((g) => g.items.map((i) => i.href.split("#")[0]!));
  it("every family section has a page for parents and for students, and a nav entry", () => {
    expect(existsSync(path.join(root, "app/portal/parent/[section]/page.tsx"))).toBe(true);
    expect(existsSync(path.join(root, "app/portal/student/[section]/page.tsx"))).toBe(true);
    for (const s of FAMILY_SECTIONS.filter((x) => x !== "overview" && x !== "profile")) { expect(hrefs(PARENT_NAV), s).toContain(`/portal/parent/${s}`); }
    for (const s of ["timetable", "attendance", "homework", "exams", "leave", "requests", "profile"]) expect(hrefs(STUDENT_NAV), s).toContain(`/portal/student/${s}`);
    expect(isFamilySection("fees")).toBe(false); expect(isFamilySection("../x")).toBe(false);
  });
  it("staff leave review is mounted for the principal and the teacher", () => {
    for (const a of ["principal", "teacher"]) expect(existsSync(path.join(root, `app/portal/${a}/student-leave/page.tsx`))).toBe(true);
  });
  it("every nav link points to a page that exists", () => {
    for (const href of [...hrefs(PARENT_NAV), ...hrefs(STUDENT_NAV)]) {
      if (!href.startsWith("/portal/")) continue;
      const p = href.replace(/^\//, "").split("/");
      const dyn = (dir: string, rest: string[]): boolean => {
        if (rest.length === 0) return existsSync(path.join(dir, "page.tsx"));
        const [h0, ...t] = rest;
        if (existsSync(path.join(dir, h0!)) && statSync(path.join(dir, h0!)).isDirectory() && dyn(path.join(dir, h0!), t)) return true;
        return readdirSync(dir).some((d) => /^\[[^.\]]+\]$/.test(d) && dyn(path.join(dir, d), t));
      };
      expect(dyn(path.join(root, "app"), p), href).toBe(true);
    }
  });
});

describe("screens render", () => {
  it.each(FAMILY_SECTIONS.flatMap((s) => (["parent", "student"] as const).map((r) => [r, s] as const)))("%s %s shows a loading state with no inline styles", (role, section) => {
    const html = renderToStaticMarkup(h(FamilyClient, { role, section }));
    expect(html).toMatch(/aria-busy="true"/);
    expect(html).not.toMatch(/\sstyle=/);
  });
  it("staff leave screen renders a loading state with no inline styles", () => {
    const html = renderToStaticMarkup(h(StaffLeaveScreen));
    expect(html).toMatch(/Student leave/); expect(html).not.toMatch(/\sstyle=/);
  });
});

describe("family service (direct API behaviour)", () => {
  const ctx = { tenantId: "t", userId: "u", role: "parent" };
  const failing = (code: string, message: string) => ({ rpc: async (fn: string) => ({ data: null, error: { code, message: `${fn}: ${message}` } }) });
  it("answers 403 with the same generic words whatever the reason, so a custody order is never revealed", async () => {
    for (const reason of ["family_access: custody_block", "family_access: no_link", "family_access: not_family", "family_access: no_info_access"]) {
      const svc = createFamilyService(failing("42501", reason) as never);
      const e = await svc.overview(ctx, "a0000001-0000-4000-8000-0000000000f1").catch((x) => x);
      expect(e).toBeInstanceOf(ApiError); expect(e.status).toBe(403); expect(e.message).toBe("You do not have access to this record");
    }
  });
  it("refuses a malformed child id before any database call", async () => {
    let calls = 0;
    const svc = createFamilyService({ rpc: async () => { calls++; return { data: {}, error: null }; } } as never);
    for (const bad of ["", "1", "../../etc", "a'; drop table students;--", null]) expect(() => svc.overview(ctx, bad as never)).toThrow();
    expect(calls).toBe(0);
  });
  it("require() refuses when the database says not allowed", async () => {
    const svc = createFamilyService({ rpc: async () => ({ data: { allowed: false }, error: null }) } as never);
    await expect(svc.require(ctx, "a0000001-0000-4000-8000-0000000000f1", "fees")).rejects.toMatchObject({ status: 403 });
  });
  it("maps database errors to safe HTTP errors", () => {
    expect(() => mapFamilyError(new RpcError("f", "P0404", "x"))).toThrowError(expect.objectContaining({ status: 404 }));
    expect(() => mapFamilyError(new RpcError("f", "P0409", "family_leave_decide_v1: campus_suspended"))).toThrowError(expect.objectContaining({ code: "campus_suspended", status: 409 }));
    expect(() => mapFamilyError(new RpcError("f", "22023", "f: dates are wrong"))).toThrowError(expect.objectContaining({ status: 422 }));
    expect(() => mapFamilyError(new RpcError("f", "XX000", "secret internals"))).toThrowError(expect.objectContaining({ status: 500, message: expect.not.stringContaining("secret") }));
  });
  it("a staff leave decision is validated before it reaches the database", async () => {
    const svc = createFamilyService({ rpc: async () => ({ data: {}, error: null }) } as never);
    expect(() => svc.leave.decide(ctx, "x", { decision: "maybe" })).toThrow();
  });
});
