import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { DEFAULT_EMAIL_FROM, SUPABASE_OTP_HTML, emailFrom, otpEmail } from "@/core/notifications/email/templates/otp";

describe("OTP email", () => {
  const m = otpEmail({ code: "483920", baseUrl: "https://dronaiq.in" }, {});
  it("uses the brand colours, badge, and a monospace code block", () => {
    expect(m.html).toContain("#0A2142"); expect(m.html).toContain("#D49B27");
    expect(m.html).toContain('src="https://dronaiq.in/brand/dronaiq-badge.png"');
    expect(m.html).toMatch(/font-family:'SFMono-Regular'[^"]*;font-size:34px[^"]*"[^>]*>483920</);
  });
  it("has a matching plain-text body and a subject with the code", () => {
    expect(m.text).toContain("Your code: 483920"); expect(m.text).toContain("10 minutes"); expect(m.text).not.toMatch(/<[a-z]/i);
    expect(m.subject).toBe("483920 is your DronaIQ verification code");
  });
  it("defaults the sender and honours EMAIL_FROM", () => {
    expect(m.from).toBe("DronaIQ <no-reply@dronaiq.in>"); expect(DEFAULT_EMAIL_FROM).toBe(m.from);
    expect(emailFrom({ EMAIL_FROM: "Drona School <hello@school.in>" })).toBe("Drona School <hello@school.in>");
    expect(emailFrom({ EMAIL_FROM: "  " })).toBe(DEFAULT_EMAIL_FROM);
    expect(emailFrom({ EMAIL_FROM: "a@b.in\r\nBcc: x@evil.com" })).toBe(DEFAULT_EMAIL_FROM);
  });
  it("only renders exactly six digits (no HTML or header injection) and a sane expiry", () => {
    for (const bad of ["12345", "1234567", "12a456", "<b>123456", "123 456", ""]) expect(() => otpEmail({ code: bad }, {}), bad).toThrow();
    expect(() => otpEmail({ code: "123456", expiresInMinutes: 0 }, {})).toThrow();
    expect(otpEmail({ code: "123456", expiresInMinutes: 5 }, {}).html).toContain("expires in 5 minutes");
  });
  it("exports Supabase HTML with the {{ .Token }} placeholder, and the committed file is in sync", () => {
    expect(SUPABASE_OTP_HTML).toContain("{{ .Token }}"); expect(SUPABASE_OTP_HTML).not.toMatch(/>[0-9]{6}</);
    const file = readFileSync("supabase/templates/otp.html", "utf8");
    expect(file).toContain("{{ .Token }}"); expect(file).not.toMatch(/>\s*[0-9]{6}\s*</);
  });
});
