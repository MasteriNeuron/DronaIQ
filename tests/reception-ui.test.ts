import { describe, expect, it } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { API_PATHS } from "@/components/reception/api";
import { DESK_SECTIONS, ReceptionClient, canSee, isDeskRole, isReceptionSection, tabHref } from "@/components/reception/ReceptionClient";
import { PassSheet } from "@/components/reception/PassSheet";
import { PRINCIPAL_NAV } from "@/components/portal-nav/principalNav";
import { TEACHER_NAV } from "@/components/portal-nav/teacherNav";
import {
  allowedMethods, checkPickupDraft, checkVisitDraft, emptyDraft, groupByDay, istClock, istDay, istInstant, isOverstay, maskPhone, onCampusFor, passPayload, pickupNextStep, visitBody, weekDays,
} from "@/lib/modules/reception/ui-logic";

const root = process.cwd();
const draft = (o: Partial<ReturnType<typeof emptyDraft>> = {}) => ({ ...emptyDraft("2026-12-22", "c1"), ...o });

describe("reception ui-logic", () => {
  it("checks a walk-in form the way the database does", () => {
    expect(checkVisitDraft(draft({ name: "A B", phone: "9811100001", purpose: "Meet" }), true)).toEqual({});
    expect(Object.keys(checkVisitDraft(draft(), true))).toEqual(["name", "phone", "purpose"]);
    expect(checkVisitDraft(draft({ name: "A B", phone: "98", purpose: "Meet" }), true).phone).toBeTruthy();
    expect(checkVisitDraft(draft({ name: "A B", phone: "9811100001", purpose: "Meet", campusId: "" }), true).campusId).toBeTruthy();
    expect(checkVisitDraft(draft({ name: "A B", phone: "9811100001", purpose: "Meet", campusId: "" }), false).campusId).toBeUndefined();
  });
  it("an appointment needs a host and a time; a guardian visit needs a child and a guardian, not a typed name", () => {
    const appt = draft({ kind: "appointment", name: "A B", phone: "9811100001", purpose: "Meet" });
    expect(Object.keys(checkVisitDraft(appt, false))).toEqual(["hostId", "startTime"]);
    expect(checkVisitDraft({ ...appt, hostId: "h", startTime: "10:00" }, false)).toEqual({});
    const g = draft({ kind: "guardian", purpose: "Chat" });
    expect(Object.keys(checkVisitDraft(g, false))).toEqual(["studentId", "guardianId"]);
    expect(checkVisitDraft({ ...g, studentId: "s", guardianId: "g" }, false)).toEqual({});
    expect(checkVisitDraft(draft({ kind: "contractor", name: "A B", phone: "9811100001", purpose: "Wire", startTime: "09:00", validUntil: "2026-12-20" }), false).validUntil).toBeTruthy();
  });
  it("builds the request body: IST times, nothing for a guardian's typed name, only fields that apply", () => {
    const b = visitBody(draft({ kind: "guardian", studentId: "s", guardianId: "g", purpose: " Chat ", name: "Typed", phone: "123" }));
    expect(b).toEqual({ visit_kind: "guardian", purpose: "Chat", student_id: "s", guardian_id: "g", campus_id: "c1" });
    const a = visitBody(draft({ kind: "appointment", name: " A B ", phone: "9811100001", purpose: "Meet", hostId: "h", date: "2026-12-23", startTime: "10:30", durationMin: "45" }));
    expect(a.expected_start).toBe("2026-12-23T05:00:00.000Z"); expect(a.expected_end).toBe("2026-12-23T05:45:00.000Z"); expect(a.host_staff_id).toBe("h"); expect(a.visitor_name).toBe("A B");
    expect(visitBody(draft({ name: "A B", phone: "9811100001", purpose: "Meet" }))).not.toHaveProperty("expected_start");
  });
  it("shows India time whatever the browser's zone", () => {
    expect(istInstant("2026-12-23", "00:30")).toBe("2026-12-22T19:00:00.000Z");
    expect(istDay("2026-12-22T19:00:00.000Z")).toBe("2026-12-23"); expect(istClock("2026-12-22T19:00:00.000Z")).toBe("00:30");
  });
  it("lays a week out Monday to Sunday and puts each appointment on its own day, in order", () => {
    expect(weekDays("2026-12-23")).toEqual(["2026-12-21", "2026-12-22", "2026-12-23", "2026-12-24", "2026-12-25", "2026-12-26", "2026-12-27"]);
    const days = weekDays("2026-12-23");
    const g = groupByDay([
      { id: "b", expected_start: "2026-12-23T08:00:00.000Z", expected_end: null, status: "expected", visitor_name: "B" }, { id: "a", expected_start: "2026-12-23T04:00:00.000Z", expected_end: null, status: "expected", visitor_name: "A" },
      { id: "x", expected_start: "2027-01-23T04:00:00.000Z", expected_end: null, status: "expected", visitor_name: "X" }, { id: "n", expected_start: null, expected_end: null, status: "expected", visitor_name: "N" },
    ], days);
    expect(g["2026-12-23"]!.map((x) => x.id)).toEqual(["a", "b"]); expect(Object.values(g).flat()).toHaveLength(2);
  });
  it("pickup: the person is chosen from the list, the methods fit the person, and a principal is needed for anything but a code", () => {
    expect(Object.keys(checkPickupDraft({ guardianId: "", authorizationId: "", method: "otp_verified", reason: "" }, ""))).toEqual(["student", "person", "reason"]);
    expect(checkPickupDraft({ guardianId: "g", authorizationId: "", method: "otp_verified", reason: "Doctor" }, "s")).toEqual({});
    expect(allowedMethods({ hasApp: true, thirdParty: false })[0]).toBe("otp_verified"); expect(allowedMethods({ hasApp: false, thirdParty: false })).not.toContain("otp_verified");
    expect(allowedMethods({ hasApp: true, thirdParty: true })).toEqual(["guardian_in_person", "written_note_verified"]);
    expect(pickupNextStep({ status: "pending_approval", verification_method: "otp_verified", authorization_id: null }, "admin_staff")).toMatchObject({ action: "approve", allowed: true });
    expect(pickupNextStep({ status: "pending_approval", verification_method: "guardian_in_person", authorization_id: null }, "admin_staff")).toMatchObject({ action: "approve", needsPrincipal: true, allowed: false });
    expect(pickupNextStep({ status: "pending_approval", verification_method: "guardian_in_person", authorization_id: null }, "principal").allowed).toBe(true);
    expect(pickupNextStep({ status: "pending_approval", verification_method: "otp_verified", authorization_id: "a" }, "admin_staff").allowed).toBe(false);
    expect(pickupNextStep({ status: "approved", verification_method: "otp_verified", authorization_id: null }, "admin_staff").action).toBe("handover");
    expect(pickupNextStep({ status: "exited", verification_method: "otp_verified", authorization_id: null }, "principal").action).toBe("none");
  });
  it("small helpers", () => {
    expect(maskPhone("+91 98111 00001")).toBe("******0001"); expect(maskPhone("12")).toBe("");
    expect(onCampusFor("2026-12-22T09:00:00Z", Date.parse("2026-12-22T10:05:00Z"))).toBe("1 h 5 min"); expect(onCampusFor("2026-12-22T09:00:00Z", Date.parse("2026-12-22T09:20:00Z"))).toBe("20 min");
    expect(isOverstay("2026-12-22T00:00:00Z", Date.parse("2026-12-22T04:30:00Z"))).toBe(true); expect(isOverstay(null, 0)).toBe(false);
    expect(passPayload("ABCD1234", "VIS/2026-12-22/001")).toBe("DRQ-VISIT:ABCD1234:VIS/2026-12-22/001");
  });
});

describe("every screen call has a server route", () => {
  const exportsMethod = (file: string, method: string) => new RegExp(`export\\s+(?:const|async function|function)\\s+${method}\\b`).test(readFileSync(file, "utf8"));
  it.each(API_PATHS.map((p) => [p.method, p.path] as const))("%s %s", (method, p) => {
    const segs = p.split("/").filter(Boolean);
    const file = path.join(root, "app", ...segs.map((s) => (s === "ID" ? "[id]" : s)), "route.ts");
    expect(existsSync(file), `${file} is missing`).toBe(true);
    expect(exportsMethod(file, method), `${method} is not exported by ${file}`).toBe(true);
  });
  const walk = (d: string): string[] => readdirSync(d).flatMap((n) => (statSync(path.join(d, n)).isDirectory() ? walk(path.join(d, n)) : n === "route.ts" ? [path.join(d, n)] : []));
  it("every reception route is wrapped, and none takes a tenant, actor, student or guardian from anything but the validated body or path", () => {
    const files = walk(path.join(root, "app/api/v1/reception"));
    expect(files.length).toBeGreaterThanOrEqual(26);
    for (const f of files) { const src = readFileSync(f, "utf8"); expect(src, f).toMatch(/tenantRoute/); expect(src, f).toMatch(/campus_ops:(gate|self_service)/); expect(src, f).not.toMatch(/tenant_id|x-tenant|actor_id|user_id/); }
  });
  it("the old gate routes no longer write visitors or pickups on their own", () => {
    const svc = readFileSync(path.join(root, "lib/modules/gate/service.ts"), "utf8");
    expect(svc).not.toMatch(/\.from\("student_gate_passes"\)\s*\.insert|\.from\("gate_visitors"\)\s*\.insert|\.update\(/);
    expect(svc).toMatch(/reception\.pickups\.handover/);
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
  it("the menus link to reception pages that exist; every tab has a page", () => {
    for (const href of [...hrefs(PRINCIPAL_NAV), ...hrefs(TEACHER_NAV)].filter((x) => x.startsWith("/portal/reception"))) expect(pageExists(href), href).toBe(true);
    for (const s of DESK_SECTIONS) expect(pageExists(tabHref(s)), s).toBe(true);
    expect(hrefs(TEACHER_NAV)).toContain("/portal/reception/my-visitors"); expect(hrefs(PRINCIPAL_NAV)).toContain("/portal/reception");
    expect(existsSync(path.join(root, "app/portal/print/visitor-pass/[id]/page.tsx"))).toBe(true);
  });
  it("sections and roles", () => {
    expect(isReceptionSection("pickup")).toBe(true); expect(isReceptionSection("../x")).toBe(false); expect(isReceptionSection("my-visitors")).toBe(true);
    expect(isDeskRole("admin_staff")).toBe(true); expect(isDeskRole("teacher")).toBe(false); expect(isDeskRole("parent")).toBe(false);
    expect(canSee("admin_staff", "pickup")).toBe(true); expect(canSee("admin_staff", "restrictions")).toBe(false); expect(canSee("admin_staff", "audit")).toBe(false);
    expect(canSee("principal", "restrictions")).toBe(true); expect(canSee("teacher", "pickup")).toBe(false); expect(canSee("teacher", "my-visitors")).toBe(true);
  });
});

describe("screens render", () => {
  it.each(DESK_SECTIONS.map((s) => [s] as const))("%s renders for a principal with no inline styles", (section) => {
    const html = renderToStaticMarkup(h(ReceptionClient, { section, role: "principal" }));
    expect(html).toMatch(/aria-label="Reception sections"/); expect(html).not.toMatch(/\sstyle=/);
  });
  it("a teacher sees only their own visitors, with no desk tabs", () => {
    const html = renderToStaticMarkup(h(ReceptionClient, { section: "pickup", role: "teacher" }));
    expect(html).toMatch(/My visitors/); expect(html).not.toMatch(/Reception sections/); expect(html).not.toMatch(/Student pickup/);
  });
  it("the badge renders with the QR, code and no inline style", () => {
    const html = renderToStaticMarkup(h(PassSheet, { schoolName: "Synthetic School", data: { qr_payload: "DRQ-VISIT:ABCD1234:VIS/1", pass: { visitor_name: "Synthetic Visitor", visit_kind: "contractor", pass_code: "ABCD1234", pass_no: "VIS/1", host_name: "Host", campus_name: "Main" } as never } }));
    expect(html).toMatch(/ABCD1234/); expect(html).toMatch(/<svg/); expect(html).toMatch(/print:hidden/); expect(html).not.toMatch(/\sstyle=/);
  });
  it("no reception component sets inline styles", () => {
    const walk = (d: string): string[] => readdirSync(d).flatMap((n) => (statSync(path.join(d, n)).isDirectory() ? walk(path.join(d, n)) : /\.tsx$/.test(n) ? [path.join(d, n)] : []));
    for (const f of walk(path.join(root, "components/reception"))) expect(readFileSync(f, "utf8"), f).not.toMatch(/\sstyle=\{/);
  });
});
