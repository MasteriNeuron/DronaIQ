/**
 * Remaining student-data read paths, probed over HTTP with a differential test. For every route that takes a student id, a principal limited to the main campus asks about
 * (a) a student at the north campus, (b) a student that does not exist, and (c) a student at their own campus. Safe means (a) and (b) are indistinguishable (same status and body,
 * apart from echoed ids) and carry nothing of the north student. The result table is printed so the inventory can quote it. The same call is made as a school-wide principal.
 * Real route handlers and the real permission gate; sign-in and storage replaced as in the other platform-http tests; PGlite.
 */
import { beforeAll, describe, expect, it, vi } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { createDb } from "./harness";
import { seedMulticampus, T, U } from "./multicampus-fixture";
import { setHttpDb, httpReq, hit, seedEntitlements } from "./http-harness";

vi.mock("@/lib/supabase/admin", async () => (await import("./http-harness")).adminClientMock());
vi.mock("@/lib/auth/session", async () => (await import("./http-harness")).sessionMock());

import { GET as welfareHealth } from "@/app/api/v1/welfare/health/[studentId]/route";
import { GET as hostelOverview } from "@/app/api/v1/hostel/students/[id]/overview/route";
import { GET as hostelHistory } from "@/app/api/v1/hostel/students/[id]/history/route";
import { GET as libNoDues } from "@/app/api/v1/library/students/[id]/no-dues/route";
import { GET as cafeMeals } from "@/app/api/v1/cafeteria/students/[id]/meals/route";
import { GET as competencies } from "@/app/api/v1/academic/students/[id]/competencies/route";
import { GET as extSafe } from "@/app/api/v1/extended-day/students/[id]/safe-accommodations/route";
import { GET as supportGuardianView } from "@/app/api/v1/student-support/students/[id]/guardian-view/route";
import { GET as teacherStudent } from "@/app/api/v1/teacher/students/[id]/route";
import { GET as medProfile } from "@/app/api/v1/medical/students/[id]/profile/route";
import { GET as medAlert } from "@/app/api/v1/medical/students/[id]/alert-card/route";
import { POST as alumniFrom } from "@/app/api/v1/alumni/profiles/from-student/[id]/route";

let db: PGlite; let st: (n: number) => string;
const A = T.A;
const NIL = "00000000-0000-4000-8000-0000000000aa";
const ROUTES: Array<[string, unknown, string, (id: string) => string, string, unknown?]> = [
  ["welfare health profile (M26)", welfareHealth, "GET", (i) => `/api/v1/welfare/health/${i}`, "studentId"],
  ["hostel overview (M?)", hostelOverview, "GET", (i) => `/api/v1/hostel/students/${i}/overview`, "id"],
  ["hostel history", hostelHistory, "GET", (i) => `/api/v1/hostel/students/${i}/history`, "id"],
  ["library no-dues (M16)", libNoDues, "GET", (i) => `/api/v1/library/students/${i}/no-dues`, "id"],
  ["cafeteria meals", cafeMeals, "GET", (i) => `/api/v1/cafeteria/students/${i}/meals`, "id"],
  ["academic competencies", competencies, "GET", (i) => `/api/v1/academic/students/${i}/competencies`, "id"],
  ["extended-day safe accommodations (M35)", extSafe, "GET", (i) => `/api/v1/extended-day/students/${i}/safe-accommodations`, "id"],
  ["student-support guardian view (M34-adjacent)", supportGuardianView, "GET", (i) => `/api/v1/student-support/students/${i}/guardian-view`, "id"],
  ["teacher student record (M20)", teacherStudent, "GET", (i) => `/api/v1/teacher/students/${i}`, "id"],
  ["medical profile (M22)", medProfile, "GET", (i) => `/api/v1/medical/students/${i}/profile`, "id"],
  ["medical alert card (M22)", medAlert, "GET", (i) => `/api/v1/medical/students/${i}/alert-card`, "id"],
  ["alumni from student (write)", alumniFrom, "POST", (i) => `/api/v1/alumni/profiles/from-student/${i}`, "id", {}],
];
const scrub = (t: string, ids: string[]) => ids.reduce((s, i) => s.split(i).join("<id>"), t);
beforeAll(async () => {
  db = await createDb(); setHttpDb(db); const fx = await seedMulticampus(db); st = fx.stu; await seedEntitlements(db, [A]);
}, 300_000);

describe("every remaining student-id route: a main-campus principal cannot tell a north-campus student from a missing one", () => {
  const table: string[] = [];
  for (const [name, h, method, path, key, body] of ROUTES) {
    it(name, async () => {
      const ask = (id: string, user: string) => hit(h as never, httpReq(method, path(id), { user, tenant: A }, body), { params: Promise.resolve({ [key]: id }) } as never);
      const north = await ask(st(14), U.cpMain), nil = await ask(NIL, U.cpMain), own = await ask(st(1), U.cpMain), wide = await ask(st(14), U.pA);
      const ids = [st(14), NIL, st(1)];
      table.push(`${name} | scoped north: ${north.status} | missing: ${nil.status} | scoped own: ${own.status} | school-wide north: ${wide.status}`);
      expect(north.status, `${name}: north vs missing :: north=${north.text.slice(0, 160)} :: missing=${nil.text.slice(0, 160)}`).toBe(nil.status);
      expect(scrub(north.text, ids), `${name}: body differs from a missing student`).toBe(scrub(nil.text, ids));
      expect(north.text).not.toMatch(/Synthetic 14|A-14/);
    });
  }
  it("prints the table", () => { console.log("\n" + table.join("\n")); });
});
