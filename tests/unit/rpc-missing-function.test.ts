import { describe, expect, it, vi } from "vitest";
import { errorResponse } from "@/lib/api/errors";
import { RpcError } from "@/lib/db/rpc";

describe("a missing database function is a clear 503, not a bare 500", () => {
  it.each(["PGRST202", "PGRST205", "42883", "42P01"])("maps %s", async (code) => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const res = errorResponse(new RpcError("trust_memberships_of_v1", code, "Could not find the function"));
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ error: "database_not_ready" });
  });
});
