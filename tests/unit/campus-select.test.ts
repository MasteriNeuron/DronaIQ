import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const read = (p: string) => readFileSync(p, "utf8");
const forms = [
  "app/admin/(console)/hostel/structure/StructureConsole.tsx",
  "app/admin/(console)/compliance/register/PageClient.tsx",
  "app/admin/(console)/compliance/standards/PageClient.tsx",
  "app/admin/(console)/compliance/frameworks/PageClient.tsx",
  "app/admin/(console)/it-assets/audits/PageClient.tsx",
  "app/admin/(console)/it-assets/reports/PageClient.tsx",
  "app/admin/(console)/alumni/AlumniDashboardConsole.tsx",
  "app/admin/(console)/alumni/profiles/ProfilesConsole.tsx",
  "app/admin/(console)/alumni/directory/DirectoryConsole.tsx",
  "app/admin/(console)/helpdesk/PageClient.tsx",
  "app/admin/(console)/helpdesk/reports/PageClient.tsx",
  "app/admin/(console)/helpdesk/queue/PageClient.tsx",
  "app/admin/(console)/medical/governance/GovernanceConsole.tsx",
];

describe("campus picker replaces raw campus UUID boxes", () => {
  for (const f of forms) {
    it(`${f} uses CampusSelect and no UUID wording`, () => {
      const s = read(f);
      expect(s).toContain("CampusSelect");
      expect(s).not.toMatch(/Campus ID \((optional )?UUID|Campus UUID|Optional campus UUID/);
    });
  }

  it("falls back to a text box when the campus list is unavailable", () => {
    const s = read("components/admin/CampusSelect.tsx");
    expect(s).toContain("/api/v1/multicampus/campuses");
    expect(s).toMatch(/!campuses \|\| campuses\.length === 0/);
    expect(s).toContain("<input");
  });
});
