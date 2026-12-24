import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { globSync } from "node:fs";

/**
 * S13 regression guard: no person-facing route may call the unscoped student or guardian reads. They stay in the service for system use (the import duplicate check) only.
 * A new route that needs a student or guardian list must use the campus-aware functions (listStudentsFor, getStudentFor, listGuardiansFor, fam_list_scoped_v1).
 */
const routes = (globSync ? globSync("app/**/route.ts") : []) as string[];
describe("S13: person-facing routes use the campus-scoped reads", () => {
  it("finds the routes", () => { expect(routes.length).toBeGreaterThan(100); });
  it("no route calls sis.listStudents, sis.getStudent or sis.listGuardians (the unscoped ones)", () => {
    const bad = routes.filter((f) => /svc\.sis\.(listStudents|getStudent|listGuardians)\(/.test(readFileSync(f, "utf8")));
    expect(bad).toEqual([]);
  });
  it("the Module 4 listing no longer reads the family tables directly", () => {
    const src = readFileSync("lib/modules/family-guardian/service.ts", "utf8");
    expect(src).toContain("fam_list_scoped_v1"); expect(src).not.toMatch(/db\.from\(def\[1\]\)/);
  });
});
