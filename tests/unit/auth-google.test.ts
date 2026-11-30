import { afterEach, describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { authOrigin } from "@/lib/auth/landing";

const h = (o: Record<string, string>) => ({ get: (k: string) => o[k] ?? null });
const env = process.env as Record<string, string | undefined>;
const before = env.NODE_ENV;
afterEach(() => { env.NODE_ENV = before; });

describe("auth origin for links and OAuth redirects", () => {
  it("is always the canonical site in production, whatever Host says", () => {
    env.NODE_ENV = "production";
    expect(authOrigin(h({ host: "evil.example" }))).toBe("https://dronaiq.in");
    expect(authOrigin(h({ host: "localhost:3000" }))).toBe("https://dronaiq.in");
  });
  it("is the local dev server in development, and never an arbitrary host", () => {
    env.NODE_ENV = "development";
    expect(authOrigin(h({ host: "localhost:3000" }))).toBe("http://localhost:3000");
    expect(authOrigin(h({ host: "demo-cbse.localhost:3000" }))).toBe("http://demo-cbse.localhost:3000");
    expect(authOrigin(h({ host: "evil.example" }))).toBe("https://dronaiq.in");
    expect(authOrigin(h({}))).toBe("https://dronaiq.in");
  });
});

describe("Google sign-in wiring", () => {
  it("login and signup offer Google through the server route (a plain link, never prefetched)", () => {
    const forms = readFileSync("components/auth/AuthForms.tsx", "utf8");
    expect(forms).toContain('"/auth/google"');
    expect(forms).toMatch(/<a href=\{href\}/);
    expect(forms).toContain("Continue with Google");
    expect(forms).toContain("Sign up with Google");
  });
  it("the route starts Google OAuth with a safe next and returns through /auth/callback", () => {
    const r = readFileSync("app/auth/google/route.ts", "utf8");
    expect(r).toContain('provider: "google"');
    expect(r).toContain("skipBrowserRedirect: true");
    expect(r).toContain("schoolNext(");
    expect(r).toContain('"/auth/callback"');
  });
  it("the callback accepts token-hash email links and OAuth codes, and sends recovery to /reset-password", () => {
    const c = readFileSync("app/auth/callback/route.ts", "utf8");
    expect(c).toContain("verifyOtp({ type, token_hash: tokenHash })");
    expect(c).toContain("exchangeCodeForSession(code)");
    expect(c).toMatch(/recovery[\s\S]*\/reset-password/);
    expect(c).toContain("landingFor(");
  });
});
