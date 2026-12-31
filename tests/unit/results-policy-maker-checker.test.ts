import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { createResultsService } from "@/lib/modules/results/service";

function stubDb(row: unknown) {
  const self: Record<string, unknown> = new Proxy({}, {
    get: (_t, prop) => {
      if (prop === "maybeSingle" || prop === "single") return () => Promise.resolve({ data: row, error: null });
      if (prop === "then") return undefined;
      return () => self;
    },
  });
  return { from: () => self, rpc: () => Promise.resolve({ data: null, error: null }) } as never;
}

describe("approving a result policy", () => {
  const actor = { tenantId: "t", userId: "maker", role: "principal" } as never;
  it("refuses the person who created it when the policy asks for maker-checker", async () => {
    const svc = createResultsService(stubDb({ id: "p", approval_status: "draft", created_by: "maker", requires_maker_checker: true }));
    await expect(svc.approvePolicyVersion(actor, "p")).rejects.toMatchObject({ status: 403, code: "self_approval_forbidden" });
  });
});
