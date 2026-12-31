import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

describe("compliance dashboard page gate", () => {
  const src = readFileSync("app/admin/(console)/compliance/page.tsx", "utf8");
  it("lets any signed-in staff in; the duty is checked by the API", () => {
    expect(src).not.toMatch(/cbse\.view/);
    expect(src).not.toMatch(/cbse_disclosure|dpdp_vault/);
  });
});
