import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { formatReportCell } from "../app/admin/(console)/analytics/_lib/api";

const ROOT = path.resolve(__dirname, "..");
const AN_DIR = path.join(ROOT, "app", "admin", "(console)", "analytics");

function walk(dir: string): string[] {
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walk(full));
    else out.push(full);
  }
  return out;
}

describe("M26 Analytics & Reporting Frontend Assurance", () => {
  it("guards layout with requireAdmin() server-side", () => {
    const layout = fs.readFileSync(path.join(AN_DIR, "layout.tsx"), "utf8");
    expect(layout).toContain("requireAdmin");
    expect(layout).not.toContain('"use client"');
  });

  it("maps all 17 verified M26 backend API routes (/api/v1/reports/** + /api/v1/mis/**)", () => {
    const apiSrc = fs.readFileSync(path.join(AN_DIR, "_lib", "api.ts"), "utf8");
    const expectedPaths = [
      "/api/v1/reports/dashboard",
      "/api/v1/reports/catalog",
      "/api/v1/reports/run",
      "/api/v1/reports/export",
      "/api/v1/reports/saved",
      "/api/v1/reports/saved/${encodeURIComponent(id)}",
      "/api/v1/reports/saved/${encodeURIComponent(id)}/run",
      "/api/v1/reports/schedules",
      "/api/v1/reports/schedules/${encodeURIComponent(id)}",
      "/api/v1/reports/schedules/${encodeURIComponent(id)}/subscription",
      "/api/v1/reports/runs",
      "/api/v1/reports/runs/${encodeURIComponent(id)}",
      "/api/v1/reports/audit",
      "/api/v1/mis/academics-summary",
      "/api/v1/mis/admissions-funnel",
      "/api/v1/mis/attendance-summary",
      "/api/v1/mis/financial-summary",
    ];
    for (const p of expectedPaths) {
      expect(apiSrc).toContain(p);
    }
  });

  it("enforces strict CSP (zero inline style={{}}, <style>, or dangerouslySetInnerHTML)", () => {
    const tsFiles = walk(AN_DIR).filter((f) => f.endsWith(".ts") || f.endsWith(".tsx"));
    expect(tsFiles.length).toBeGreaterThanOrEqual(10);
    for (const f of tsFiles) {
      const src = fs.readFileSync(f, "utf8");
      expect(src, `inline style in ${f}`).not.toMatch(/style\s*=\s*\{\{/);
      expect(src, `<style> tag in ${f}`).not.toMatch(/<style[\s>]/);
      expect(src, `dangerouslySetInnerHTML in ${f}`).not.toContain("dangerouslySetInnerHTML");
    }
  });

  it("never calls service-role admin clients or M22/M34 student PII endpoints from the frontend", () => {
    const tsFiles = walk(AN_DIR).filter((f) => f.endsWith(".ts") || f.endsWith(".tsx"));
    for (const f of tsFiles) {
      const src = fs.readFileSync(f, "utf8");
      expect(src).not.toContain("createAdminClient");
      expect(src).not.toContain("/api/v1/safeguarding");
      expect(src).not.toContain("/api/v1/health");
      expect(src).not.toContain("/api/v1/sped");
    }
  });

  it("renders suppressed small-cohort cells as withheld rather than zero or blank", () => {
    const suppressedRow = { group: "Grade 12A", count: 2, suppressed: true };
    const countCell = formatReportCell({ key: "count", label: "Count", type: "count" }, suppressedRow);
    expect(countCell).toEqual({ text: "withheld", withheld: true });

    const textCell = formatReportCell({ key: "group", label: "Group", type: "text" }, suppressedRow);
    expect(textCell).toEqual({ text: "Grade 12A", withheld: false });

    const nullCount = formatReportCell({ key: "count", label: "Count", type: "count" }, { group: "Small", count: null });
    expect(nullCount).toEqual({ text: "withheld", withheld: true });
  });

  it("formats paise money values cleanly in INR", () => {
    const moneyCell = formatReportCell({ key: "collected", label: "Collected", type: "money" }, { collected: 125050 });
    expect(moneyCell).toEqual({ text: "INR 1250.50", withheld: false });
  });
});
