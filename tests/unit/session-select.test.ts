import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

describe("session pickers replace raw session IDs", () => {
  it("event create form and house forms use the session dropdown", () => {
    const manage = readFileSync("app/admin/(console)/events/manage/EventManageConsole.tsx", "utf8");
    const acts = readFileSync("app/admin/(console)/events/activities/ActivitiesConsole.tsx", "utf8");
    expect(manage).toMatch(/<SessionSelect id="cr-session"/);
    expect(manage).toMatch(/<CampusSelect id="cr-campus"/);
    expect(manage).not.toMatch(/Session UUID/);
    expect(acts).toMatch(/<SessionSelect id="hm-sess"/);
    expect(acts).toMatch(/<SessionSelect id="pt-sess"/);
  });
  it("the dropdown falls back to a text box and can preselect the active session", () => {
    const src = readFileSync("components/admin/SessionSelect.tsx", "utf8");
    expect(src).toMatch(/\/api\/v1\/academics\/sessions/);
    expect(src).toMatch(/preselectActive/);
    expect(src).toMatch(/<input/);
  });
});
