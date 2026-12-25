import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import {
  canDecideAccessRequest,
  isSelfTarget,
  toFormulaSafeCsv,
} from "@/app/admin/(console)/iam/_lib/api";

const walk = (dir: string): string[] =>
  readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    return statSync(full).isDirectory() ? walk(full) : [full];
  });

const IAM_UI_DIR = "app/admin/(console)/iam";
const IAM_API_DIR = "app/api/v1/iam";

describe("M27 IAM Frontend — Route Coverage & Security Guarantees", () => {
  const uiFiles = walk(IAM_UI_DIR)
    .map((f) => f.replace(/\\/g, "/"))
    .filter((f) => /\.(ts|tsx)$/.test(f));

  const apiRoutes = walk(IAM_API_DIR)
    .map((f) => f.replace(/\\/g, "/"))
    .filter((f) => f.endsWith("/route.ts"));

  it("verifies all 20 backend /api/v1/iam/** routes exist and are mapped in _lib/api.ts", () => {
    expect(apiRoutes.length).toBe(20);
    const apiSrc = readFileSync(`${IAM_UI_DIR}/_lib/api.ts`, "utf8");
    const expectedPaths = [
      "/api/v1/iam/me",
      "/api/v1/iam/members",
      "/api/v1/iam/members/${encodeURIComponent(id)}",
      "/api/v1/iam/members/${encodeURIComponent(id)}/effective",
      "/api/v1/iam/members/${encodeURIComponent(id)}/status",
      "/api/v1/iam/members/${encodeURIComponent(id)}/role",
      "/api/v1/iam/members/${encodeURIComponent(id)}/extra-roles",
      "/api/v1/iam/members/${encodeURIComponent(id)}/scopes",
      "/api/v1/iam/requests",
      "/api/v1/iam/requests/${encodeURIComponent(id)}",
      "/api/v1/iam/requests/${encodeURIComponent(id)}/decision",
      "/api/v1/iam/grants",
      "/api/v1/iam/grants/${encodeURIComponent(id)}",
      "/api/v1/iam/policy",
      "/api/v1/iam/reviews",
      "/api/v1/iam/reviews/${encodeURIComponent(id)}",
      "/api/v1/iam/reviews/${encodeURIComponent(reviewId)}/items/${encodeURIComponent(itemId)}",
      "/api/v1/iam/reviews/${encodeURIComponent(id)}/close",
      "/api/v1/iam/inactive",
      "/api/v1/iam/events",
    ];
    for (const p of expectedPaths) {
      expect(apiSrc, p).toContain(p);
    }
  });

  it("enforces server-side requireAdmin() on layout and all 7 IAM pages", () => {
    const pages = uiFiles.filter((f) => f.endsWith("/page.tsx") || f.endsWith("/layout.tsx"));
    expect(pages.length).toBe(8);
    for (const p of pages) {
      const content = readFileSync(p, "utf8");
      expect(content, p).toContain("requireAdmin(");
      expect(content, p).not.toMatch(/^\s*["']use client["']/);
    }
  });

  it("contains zero inline style attributes or <style> tags (strict CSP)", () => {
    for (const f of uiFiles) {
      const content = readFileSync(f, "utf8");
      expect(content, f).not.toMatch(/\bstyle=\{\{/);
      expect(content, f).not.toMatch(/<style[\s>]/i);
    }
  });

  it("never renders or logs passwords, tokens, OTP secrets, or recovery codes", () => {
    for (const f of uiFiles) {
      const content = readFileSync(f, "utf8");
      expect(content, f).not.toMatch(/access_token|refresh_token|otp_secret|recovery_code|ciphertext/i);
      expect(content, f).not.toMatch(/console\.(log|debug|info|warn|error)\(/);
    }
  });
});

describe("M27 IAM Frontend — Synthetic Multi-School / Multi-Campus Security Predicates", () => {
  const schoolA_campusNorth_principal = "11111111-1111-4111-8111-111111111101";
  const schoolA_campusSouth_admin = "11111111-1111-4111-8111-111111111102";
  const schoolB_campusEast_principal = "22222222-2222-4222-8222-222222222201";

  it("blocks self-target lifecycle mutations while allowing peer administration", () => {
    expect(isSelfTarget(schoolA_campusNorth_principal, schoolA_campusNorth_principal)).toBe(true);
    expect(isSelfTarget(schoolA_campusNorth_principal, schoolA_campusSouth_admin)).toBe(false);
    expect(isSelfTarget(schoolA_campusNorth_principal, schoolB_campusEast_principal)).toBe(false);
    expect(isSelfTarget(null, schoolA_campusNorth_principal)).toBe(false);
  });

  it("enforces maker-checker: blocks self-approval and already-decided requests", () => {
    expect(
      canDecideAccessRequest(schoolA_campusSouth_admin, {
        requester_user_id: schoolA_campusSouth_admin,
        status: "pending",
      }),
    ).toBe(false);
    expect(
      canDecideAccessRequest(schoolA_campusNorth_principal, {
        requester_user_id: schoolA_campusSouth_admin,
        status: "pending",
      }),
    ).toBe(true);
    expect(
      canDecideAccessRequest(schoolA_campusNorth_principal, {
        requester_user_id: schoolA_campusSouth_admin,
        status: "approved",
      }),
    ).toBe(false);
  });

  it("escapes CSV formula injection vectors in audit log exports", () => {
    const csv = toFormulaSafeCsv(
      ["Action", "Reason"],
      [
        ["member.role", "=CMD|' /C calc'!A0"],
        ["policy.set", "+SUM(A1:A2)"],
        ["review.close", 'Normal, "quoted" reason'],
      ],
    );
    const lines = csv.split("\r\n");
    expect(lines[1]).toBe("member.role,'=CMD|' /C calc'!A0");
    expect(lines[2]).toBe("policy.set,'+SUM(A1:A2)");
    expect(lines[3]).toBe('review.close,"Normal, ""quoted"" reason"');
  });
});
