import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";

const ROOT = process.cwd();
const M03_DIR = path.join(ROOT, "app", "admin", "(console)", "students");

function walkTsx(dir: string): string[] {
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walkTsx(full));
    else if (full.endsWith(".tsx")) out.push(full);
  }
  return out;
}

const M03_PAGES = [
  { file: path.join(M03_DIR, "page.tsx"), route: "/admin/students" },
  { file: path.join(M03_DIR, "admissions", "page.tsx"), route: "/admin/students/admissions" },
  { file: path.join(M03_DIR, "allocations", "page.tsx"), route: "/admin/students/allocations" },
  { file: path.join(M03_DIR, "cards", "page.tsx"), route: "/admin/students/cards" },
  { file: path.join(M03_DIR, "documents", "page.tsx"), route: "/admin/students/documents" },
  { file: path.join(M03_DIR, "history", "page.tsx"), route: "/admin/students/history" },
  { file: path.join(M03_DIR, "promotions", "page.tsx"), route: "/admin/students/promotions" },
];

describe("M03 Student Information Management — Server-Side Auth & CSP", () => {
  it("guards layout.tsx and all 7 admin pages server-side via requireStudentModule -> requireAdmin", () => {
    const accessSrc = fs.readFileSync(path.join(M03_DIR, "_lib", "access.ts"), "utf8");
    expect(accessSrc).toContain('import "server-only"');
    expect(accessSrc).toContain("requireAdmin(");

    const layoutSrc = fs.readFileSync(path.join(M03_DIR, "layout.tsx"), "utf8");
    expect(layoutSrc).not.toMatch(/["']use client["']/);
    expect(layoutSrc).toContain('requireStudentModule("/admin/students")');

    for (const { file, route } of M03_PAGES) {
      const src = fs.readFileSync(file, "utf8");
      const rel = path.relative(ROOT, file);
      expect(src, `${rel} must be a Server Component`).not.toMatch(/["']use client["']/);
      expect(src, `${rel} must call requireStudentModule("${route}")`).toContain(
        `requireStudentModule("${route}")`,
      );
    }
  });

  it("contains zero inline style attributes or <style> tags across all M03 TSX files", () => {
    const files = walkTsx(M03_DIR);
    expect(files.length).toBeGreaterThanOrEqual(15);
    for (const f of files) {
      const src = fs.readFileSync(f, "utf8");
      const rel = path.relative(ROOT, f);
      expect(src, `Inline style prop found in ${rel}`).not.toMatch(/\bstyle=\{\{/);
      expect(src, `Inline style tag found in ${rel}`).not.toMatch(/<style[\s>]/i);
    }
  });
});
