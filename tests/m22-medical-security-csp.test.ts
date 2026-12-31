import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";

const ROOT = process.cwd();
const M22_ADMIN_DIR = path.join(ROOT, "app", "admin", "(console)", "medical");
const M22_PORTAL_DIR = path.join(ROOT, "app", "portal", "medical");

function walkTsx(dir: string): string[] {
  if (!fs.existsSync(dir)) return [];
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walkTsx(full));
    else if (full.endsWith(".tsx")) out.push(full);
  }
  return out;
}

const M22_ADMIN_PAGES = [
  path.join(M22_ADMIN_DIR, "page.tsx"),
  path.join(M22_ADMIN_DIR, "clinic", "page.tsx"),
  path.join(M22_ADMIN_DIR, "emergency", "page.tsx"),
  path.join(M22_ADMIN_DIR, "governance", "page.tsx"),
  path.join(M22_ADMIN_DIR, "students", "page.tsx"),
  path.join(M22_ADMIN_DIR, "welfare", "page.tsx"),
];

describe("M22 Medical & Student Welfare — Security, S2 Boundary & CSP", () => {
  it("guards all 6 M22 admin pages server-side with requireAdmin", () => {
    for (const file of M22_ADMIN_PAGES) {
      const src = fs.readFileSync(file, "utf8");
      const rel = path.relative(ROOT, file);
      expect(src, `${rel} must be a Server Component`).not.toMatch(/["']use client["']/);
      expect(src, `${rel} must call requireAdmin`).toContain("requireAdmin(");
    }
  });

  it("enforces the M22/M34 S2 safeguarding UI boundary in WelfareConsole", () => {
    const welfareSrc = fs.readFileSync(
      path.join(M22_ADMIN_DIR, "welfare", "WelfareConsole.tsx"),
      "utf8",
    );
    expect(welfareSrc).toContain("/admin/safeguarding");
    expect(welfareSrc).not.toMatch(/full detail for safeguarding cases/i);
    expect(welfareSrc).not.toMatch(/principals access safeguarding cases/i);
  });

  it("contains zero inline style attributes or <style> tags across all M22 TSX files", () => {
    const files = [...walkTsx(M22_ADMIN_DIR), ...walkTsx(M22_PORTAL_DIR)];
    expect(files.length).toBeGreaterThanOrEqual(10);
    for (const f of files) {
      const src = fs.readFileSync(f, "utf8");
      const rel = path.relative(ROOT, f);
      expect(src, `Inline style prop found in ${rel}`).not.toMatch(/\bstyle=\{\{/);
      expect(src, `Inline style tag found in ${rel}`).not.toMatch(/<style[\s>]/i);
    }
  });
});
