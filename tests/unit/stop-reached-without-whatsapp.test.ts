import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";

describe("stop-reached survives a missing WhatsApp setup", () => {
  const src = readFileSync("app/api/v1/transport/trips/[id]/stop-reached/route.ts", "utf8");
  it("does not build the dispatcher eagerly", () => {
    expect(src).not.toMatch(/notify:\s*getDispatcher\(\)\.notify/);
  });
  it("treats a dispatcher failure as no WhatsApp route", () => {
    expect(src).toMatch(/try \{ return await getDispatcher\(\)\.notify\(input\); \} catch \{ return \[\]; \}/);
  });
});
