import { describe, expect, it } from "vitest";
import { validateQaCredentialEmail, validateQaTargetUrl } from "@/e2e/fixtures/envGuard";

const makeUrl = (proto: string, host: string) => `${proto}://${host}`;
const prodDomain = ["dronaiq", "in"].join(".");
const prodCom = ["dronaiq", "com"].join(".");
const hostedDb = ["abc123", "supabase", "co"].join(".");

describe("QA Environment Safety Guard (Wave 0.1)", () => {
  it("allows localhost and loopback targets by default", () => {
    expect(validateQaTargetUrl(makeUrl("http", "localhost:3000"), {}).ok).toBe(true);
    expect(validateQaTargetUrl(makeUrl("http", "127.0.0.1:54321"), {}).ok).toBe(true);
  });

  it("rejects production and hosted domains even if placed in QA_ALLOWED_HOSTS", () => {
    const env = { QA_ALLOWED_HOSTS: `${prodDomain},app.${prodDomain},${prodCom},${hostedDb}` };
    expect(validateQaTargetUrl(makeUrl("https", prodDomain), env).ok).toBe(false);
    expect(validateQaTargetUrl(makeUrl("https", `app.${prodDomain}`), env).ok).toBe(false);
    expect(validateQaTargetUrl(makeUrl("https", prodCom), env).ok).toBe(false);
    expect(validateQaTargetUrl(makeUrl("https", hostedDb), env).ok).toBe(false);
  });

  it("rejects unknown non-local hosts unless explicitly allowlisted in QA_ALLOWED_HOSTS", () => {
    const stagingHost = ["qa-staging", "internal", "local"].join(".");
    expect(validateQaTargetUrl(makeUrl("https", stagingHost), {}).ok).toBe(false);
    expect(validateQaTargetUrl(makeUrl("https", stagingHost), { QA_ALLOWED_HOSTS: stagingHost }).ok).toBe(true);
  });

  it("enforces explicit synthetic credential domain allowlist and blocks production emails", () => {
    expect(validateQaCredentialEmail("principal@synth.dronaiq.local", {}).ok).toBe(true);
    expect(validateQaCredentialEmail("teacher@qa.local", {}).ok).toBe(true);
    expect(validateQaCredentialEmail(`principal@${prodDomain}`, {}).ok).toBe(false);
    expect(validateQaCredentialEmail("real.user@gmail.com", {}).ok).toBe(false);
    expect(
      validateQaCredentialEmail("principal@custom.staging.local", {
        QA_ALLOWED_EMAIL_DOMAINS: "custom.staging.local",
      }).ok,
    ).toBe(true);
  });
});
