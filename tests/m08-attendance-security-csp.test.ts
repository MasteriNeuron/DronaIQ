import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";

const ROOT = process.cwd();
const M08_DIR = path.join(ROOT, "app", "admin", "(console)", "attendance");

function walkTsx(dir: string): string[] {
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walkTsx(full));
    else if (full.endsWith(".tsx")) out.push(full);
  }
  return out;
}

describe("M08 Attendance — Server-Side Auth & CSP Compliance", () => {
  it("guards all M08 admin pages server-side with requireAdmin", () => {
    const pages = walkTsx(M08_DIR).filter((f) => path.basename(f) === "page.tsx");
    expect(pages.length).toBeGreaterThanOrEqual(4);
    for (const file of pages) {
      const src = fs.readFileSync(file, "utf8");
      const rel = path.relative(ROOT, file);
      expect(src, `${rel} must be a Server Component`).not.toMatch(/["']use client["']/);
      expect(src, `${rel} must call requireAdmin`).toContain("requireAdmin(");
    }
  });

  it("contains zero inline style attributes or <style> tags across all M08 TSX files", () => {
    const files = walkTsx(M08_DIR);
    for (const f of files) {
      const src = fs.readFileSync(f, "utf8");
      const rel = path.relative(ROOT, f);
      expect(src, `Inline style prop found in ${rel}`).not.toMatch(/\bstyle=\{\{/);
      expect(src, `Inline style tag found in ${rel}`).not.toMatch(/<style[\s>]/i);
    }
  });
});
