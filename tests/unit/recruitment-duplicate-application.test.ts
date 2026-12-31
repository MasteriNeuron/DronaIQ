import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { createRecruitmentService } from "@/lib/modules/recruitment/service";

// A tiny chainable stub: every filter returns itself, the final await resolves to the queued result.
function stubDb(results: Record<string, { data: unknown; error: unknown }>) {
  const make = (table: string) => {
    const q: Record<string, unknown> = {};
    const self = new Proxy(q, {
      get: (_t, prop) => {
        if (prop === "then") return (res: (v: unknown) => void) => res(results[table] ?? { data: [], error: null });
        if (prop === "maybeSingle" || prop === "single") return () => Promise.resolve(results[table] ?? { data: null, error: null });
        return () => self;
      },
    });
    return self;
  };
  return { from: (t: string) => make(t) } as never;
}

describe("createApplication", () => {
  it("refuses the same email applying twice to one opening with a 409", async () => {
    const OPENING = "7c576bc4-717d-48b3-be07-ef32d35cd7c1";
    const db = stubDb({ job_openings: { data: { id: OPENING, status: "open" }, error: null }, job_applications: { data: [{ id: "x" }], error: null } });
    const svc = createRecruitmentService(db);
    await expect(
      svc.createApplication({ tenantId: "t", userId: "u", role: "principal" } as never, { job_opening_id: OPENING, candidate_name: "A", email: "a@example.test" }),
    ).rejects.toMatchObject({ status: 409 });
  });
});
