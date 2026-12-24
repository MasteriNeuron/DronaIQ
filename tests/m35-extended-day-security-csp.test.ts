import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import {
  EXT_PAGE_DUTIES,
  hasRequiredExtDuty,
  type ExtAccessSnapshot,
} from "../app/admin/(console)/extended-day/_lib/duty-policy";

type ExtAdminRoute = keyof typeof EXT_PAGE_DUTIES;

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    return statSync(full).isDirectory() ? walk(full) : [full];
  });
}

const M35_ADMIN_DIR = "app/admin/(console)/extended-day";
const M35_PORTAL_DIR = "app/portal/extended-day";

const EXPECTED_ADMIN_ROUTES: readonly ExtAdminRoute[] = [
  "/admin/extended-day",
  "/admin/extended-day/programmes",
  "/admin/extended-day/clubs",
  "/admin/extended-day/enrolments",
  "/admin/extended-day/waitlist",
  "/admin/extended-day/sessions",
  "/admin/extended-day/staff",
  "/admin/extended-day/attendance",
  "/admin/extended-day/check-in-out",
  "/admin/extended-day/pickups",
  "/admin/extended-day/billing",
  "/admin/extended-day/reports",
];

describe("M35 Extended Day & Clubs — Admin Authentication & Duty Protection", () => {
  it("protects the extended-day layout with requireAdmin('/admin/extended-day')", () => {
    const layoutSrc = readFileSync(join(M35_ADMIN_DIR, "layout.tsx"), "utf8");
    expect(layoutSrc).not.toMatch(/["']use client["']/);
    expect(layoutSrc).toContain('requireAdmin("/admin/extended-day")');
  });

  it("protects every M35 admin page with server-side requireAdmin(exactRoute) and M35 duty check", () => {
    const pageFiles = walk(M35_ADMIN_DIR)
      .map((f) => f.replace(/\\/g, "/"))
      .filter((f) => f.endsWith("/page.tsx"));

    expect(pageFiles.length).toBe(EXPECTED_ADMIN_ROUTES.length);

    for (const file of pageFiles) {
      const route = ("/admin" + file.replace(/^app\/admin\/\(console\)/, "").replace(/\/?page\.tsx$/, "")) as ExtAdminRoute;
      expect(EXPECTED_ADMIN_ROUTES).toContain(route);

      const src = readFileSync(file, "utf8");
      expect(src, `${file} must be a Server Component`).not.toMatch(/["']use client["']/);
      expect(src, `${file} must call requireAdmin("${route}")`).toContain(`requireAdmin("${route}")`);
      expect(src, `${file} must enforce checkExtendedDayDuty`).toContain("checkExtendedDayDuty");
      expect(src, `${file} must reference EXT_PAGE_DUTIES`).toContain("EXT_PAGE_DUTIES");
      expect(src, `${file} must never trust getSession()`).not.toMatch(/getSession\s*\(/);
    }
  });

  it("keeps the parent/student portal page under portal auth (never requires admin)", () => {
    const portalSrc = readFileSync(join(M35_PORTAL_DIR, "page.tsx"), "utf8");
    expect(portalSrc).not.toContain("requireAdmin");
  });

  it("denies implicit access from general school roles (principal, admin, teacher) without M35 duties", () => {
    for (const role of ["principal", "admin", "owner", "teacher", "staff"]) {
      const access: ExtAccessSnapshot = {
        membership_role: role,
        is_admin: true,
        duties: [],
      };
      for (const route of EXPECTED_ADMIN_ROUTES) {
        expect(hasRequiredExtDuty(access, EXT_PAGE_DUTIES[route]), `${role} on ${route}`).toBe(false);
      }
    }
    expect(hasRequiredExtDuty(null, EXT_PAGE_DUTIES["/admin/extended-day"])).toBe(false);
  });

  it("enforces duty-based least privilege across M35 administrative surfaces", () => {
    const coordinator: ExtAccessSnapshot = {
      membership_role: "staff",
      is_admin: false,
      duties: [{ id: "d1", role: "coordinator", campus_id: "c1" }],
    };
    for (const route of EXPECTED_ADMIN_ROUTES) {
      expect(hasRequiredExtDuty(coordinator, EXT_PAGE_DUTIES[route]), `coordinator on ${route}`).toBe(true);
    }

    const financeViewer: ExtAccessSnapshot = {
      membership_role: "staff",
      is_admin: false,
      duties: [{ id: "d2", role: "finance_viewer", campus_id: "c1" }],
    };
    expect(hasRequiredExtDuty(financeViewer, EXT_PAGE_DUTIES["/admin/extended-day/billing"])).toBe(true);
    expect(hasRequiredExtDuty(financeViewer, EXT_PAGE_DUTIES["/admin/extended-day/reports"])).toBe(true);
    expect(hasRequiredExtDuty(financeViewer, EXT_PAGE_DUTIES["/admin/extended-day/pickups"])).toBe(false);
    expect(hasRequiredExtDuty(financeViewer, EXT_PAGE_DUTIES["/admin/extended-day/staff"])).toBe(false);

    const instructor: ExtAccessSnapshot = {
      membership_role: "teacher",
      is_admin: false,
      duties: [{ id: "d3", role: "instructor", campus_id: "c1" }],
    };
    expect(hasRequiredExtDuty(instructor, EXT_PAGE_DUTIES["/admin/extended-day/attendance"])).toBe(true);
    expect(hasRequiredExtDuty(instructor, EXT_PAGE_DUTIES["/admin/extended-day/sessions"])).toBe(true);
    expect(hasRequiredExtDuty(instructor, EXT_PAGE_DUTIES["/admin/extended-day/billing"])).toBe(false);
    expect(hasRequiredExtDuty(instructor, EXT_PAGE_DUTIES["/admin/extended-day/pickups"])).toBe(false);

    const supervisor: ExtAccessSnapshot = {
      membership_role: "staff",
      is_admin: false,
      duties: [{ id: "d4", role: "supervisor", campus_id: "c1" }],
    };
    expect(hasRequiredExtDuty(supervisor, EXT_PAGE_DUTIES["/admin/extended-day/check-in-out"])).toBe(true);
    expect(hasRequiredExtDuty(supervisor, EXT_PAGE_DUTIES["/admin/extended-day/pickups"])).toBe(true);
    expect(hasRequiredExtDuty(supervisor, EXT_PAGE_DUTIES["/admin/extended-day/billing"])).toBe(false);
  });
});

describe("M35 Extended Day & Clubs — Content Security Policy (CSP) Compliance", () => {
  it("contains zero inline JSX style={...} attributes or <style> tags across all M35 admin and portal TSX files", () => {
    const tsxFiles = [...walk(M35_ADMIN_DIR), ...walk(M35_PORTAL_DIR)]
      .map((f) => f.replace(/\\/g, "/"))
      .filter((f) => f.endsWith(".tsx"));

    expect(tsxFiles.length).toBeGreaterThanOrEqual(27);

    for (const file of tsxFiles) {
      const src = readFileSync(file, "utf8");
      expect(src, `${file} must not use inline style={}`).not.toMatch(/\sstyle=\{/);
      expect(src, `${file} must not embed <style> blocks`).not.toMatch(/<style[\s>]/i);
    }
  });
});

describe("M35 Extended Day & Clubs — S15 Replayed Checkout Verification", () => {
  it("recognises a fresh handover ONLY when both attendance and pickup_event are present", async () => {
    const { classifyCheckoutOutcome } = await import("../app/admin/(console)/extended-day/_lib/api");
    const fresh = classifyCheckoutOutcome({
      attendance: {
        id: "att-1",
        session_id: "sess-1",
        student_id: "stu-1",
        status: "checked_out",
        checked_in_at: "2026-12-24T10:00:00Z",
        checked_out_at: "2026-12-24T11:30:00Z",
        notes: null,
        correction_reason: null,
      },
      pickup_event: {
        id: "ev-1",
        session_id: "sess-1",
        student_id: "stu-1",
        picked_up_by_name: "Asha Verma",
        verification_method: "guardian_id_check",
        id_last4: "4219",
        early_departure: false,
        picked_up_at: "2026-12-24T11:30:00Z",
        notes: null,
      },
    });
    expect(fresh.kind).toBe("fresh_handover");
    if (fresh.kind === "fresh_handover") {
      expect(fresh.pickupEvent.picked_up_by_name).toBe("Asha Verma");
    }
  });

  it("classifies a bare HTTP 201 attendance row as already_checked_out (never a fresh pickup)", async () => {
    const { classifyCheckoutOutcome } = await import("../app/admin/(console)/extended-day/_lib/api");
    const replay = classifyCheckoutOutcome({
      id: "att-1",
      session_id: "sess-1",
      student_id: "stu-1",
      status: "checked_out",
      checked_in_at: "2026-12-24T10:00:00Z",
      checked_out_at: "2026-12-24T11:30:00Z",
      notes: null,
      correction_reason: null,
    });
    expect(replay.kind).toBe("already_checked_out");
  });

  it("fails safely (unconfirmed) on missing pickup_event, malformed payloads, or null responses", async () => {
    const { classifyCheckoutOutcome } = await import("../app/admin/(console)/extended-day/_lib/api");
    expect(classifyCheckoutOutcome(null).kind).toBe("unconfirmed");
    expect(classifyCheckoutOutcome("ok").kind).toBe("unconfirmed");
    expect(classifyCheckoutOutcome({}).kind).toBe("unconfirmed");
    expect(
      classifyCheckoutOutcome({
        attendance: { id: "att-1", checked_out_at: "2026-12-24T11:30:00Z" },
      }).kind,
    ).toBe("unconfirmed");
    expect(
      classifyCheckoutOutcome({
        attendance: { id: "att-1", checked_out_at: "2026-12-24T11:30:00Z" },
        pickup_event: { id: "", picked_up_by_name: "" },
      }).kind,
    ).toBe("unconfirmed");
  });

  it("CheckInOutClient classifies checkout responses instead of dereferencing res.pickup_event blindly", () => {
    const src = readFileSync(join(M35_ADMIN_DIR, "_components/CheckInOutClient.tsx"), "utf8");
    expect(src).toContain("classifyCheckoutOutcome(res)");
    expect(src).toContain('outcome.kind === "already_checked_out"');
    expect(src).not.toContain("res.pickup_event.");
  });
});
