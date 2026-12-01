import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { redirectToPath } from "@/lib/http/redirect";

describe("redirects stay on the visitor's domain", () => {
  it("sends a relative Location, never the server's internal address", () => {
    const r = redirectToPath("/onboarding");
    expect(r.status).toBe(303);
    expect(r.headers.get("location")).toBe("/onboarding");
  });
  it("refuses to point at another site", () => {
    for (const bad of ["//evil.example", "https://evil.example", "/\\evil.example", "evil"]) expect(redirectToPath(bad).headers.get("location")).toBe("/");
  });
  it("sign-in, Google and enquiry routes do not build redirects from request.url", () => {
    for (const f of ["app/auth/callback/route.ts", "app/auth/google/route.ts", "app/api/enquiry/route.ts"]) {
      expect(readFileSync(f, "utf8"), f).not.toMatch(/new URL\([^)]*request\.url\)/);
    }
  });
});
