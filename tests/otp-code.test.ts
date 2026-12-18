import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { OtpCode } from "@/lib/auth/otp";
import { OTP_INPUT_PATTERN } from "@/lib/auth/otp-format";

describe("emailed code length", () => {
  it("accepts 6, 7 and 8 digits (the project's email-code length may be either)", () => {
    for (const ok of ["123456", "1234567", "12345678", " 12345678 "]) expect(OtpCode.safeParse(ok).success, ok).toBe(true);
  });
  it("refuses anything that is not 6 to 8 digits", () => {
    for (const bad of ["12345", "123456789", "12a45678", "1234 5678", "", "１２３４５６"]) expect(OtpCode.safeParse(bad).success, bad).toBe(false);
  });
  it("the HTML pattern agrees with the server check", () => {
    const re = new RegExp(`^${OTP_INPUT_PATTERN}$`);
    for (const v of ["123456", "12345678"]) expect(re.test(v)).toBe(true);
    for (const v of ["12345", "123456789"]) expect(re.test(v)).toBe(false);
  });
  it("no form or action still hard-codes six digits", () => {
    for (const f of ["app/(auth)/actions.ts", "app/sites/[tenantSlug]/login/actions.ts", "components/auth/AuthForms.tsx", "components/auth/SchoolAuth.tsx"]) {
      const s = readFileSync(f, "utf8");
      expect(s, f).not.toMatch(/\\d\{6\}|maxLength=\{6\}/);
    }
  });
});
