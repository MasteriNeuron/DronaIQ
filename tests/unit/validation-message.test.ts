import { describe, expect, it } from "vitest";
import { z } from "zod";
import { errorResponse, validationMessage } from "../../lib/api/errors";

describe("validation errors carry a readable message", () => {
  it("joins the first issues", () => {
    expect(validationMessage([{ path: "ends_on", message: "ends_on must be on or after starts_on" }])).toBe("Please check the details: ends_on must be on or after starts_on.");
    expect(validationMessage([{ path: "name", message: "Required" }, { path: "a", message: "x" }, { path: "b", message: "y" }, { path: "c", message: "z" }])).toContain("(and 1 more)");
  });
  it("the 400 body keeps error and issues and adds message", async () => {
    const r = z.object({ code: z.string().min(2) }).safeParse({ code: "x" });
    if (r.success) throw new Error("expected failure");
    const res = errorResponse(r.error);
    const body = await res.json();
    expect(res.status).toBe(400);
    expect(body.error).toBe("invalid_request");
    expect(body.issues[0].path).toBe("code");
    expect(body.message).toMatch(/^Please check the details: code: /);
  });
});
