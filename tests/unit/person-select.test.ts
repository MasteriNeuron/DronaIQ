import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { PersonSelect } from "@/components/admin/PersonSelect";

const noop = () => {};
describe("PersonSelect", () => {
  it("starts as a searchable box, not an id box", () => {
    const html = renderToStaticMarkup(createElement(PersonSelect, { kind: "student", value: "", onChange: noop, className: "x" }));
    expect(html).toContain('role="combobox"');
    expect(html).toContain("Type a name or admission number");
    expect(html).not.toMatch(/UUID/i);
  });
  it("shows a chosen person with a Change button", () => {
    const html = renderToStaticMarkup(createElement(PersonSelect, { kind: "staff", value: "6f1c2a9e-1111-4222-8333-444455556666", onChange: noop }));
    expect(html).toContain("Change");
    expect(html).toContain("6f1c2a9e");
  });
});

describe("single-line student and staff-login id boxes are gone from the console", () => {
  const walk = (d: string, out: string[] = []): string[] => {
    for (const n of readdirSync(d)) { const p = join(d, n); if (statSync(p).isDirectory()) walk(p, out); else if (p.endsWith(".tsx")) out.push(p); }
    return out;
  };
  it("no <input placeholder=\"Student UUID\"> remains where a picker can be used", () => {
    const bad = walk("app").filter((f) => !f.endsWith("portal/helpdesk/page.tsx")).filter((f) => /<input\b(?:[^<>]|=>)*?placeholder="(Student UUID|Staff user UUID|Staff User UUID \*|M13 Staff User UUID)"(?:[^<>]|=>)*?\/>/.test(readFileSync(f, "utf8")));
    // portal/helpdesk and portal/student-support are parent-facing and intentionally keep their own wording
    expect(bad).toEqual([]);
  });
});

import { readdirSync as _rd, readFileSync as _rf, statSync as _st } from "node:fs";
import { join as _j } from "node:path";
describe("school console forms do not ask for a student, campus or session id", () => {
  const walk = (d: string): string[] => _rd(d).flatMap((n) => { const p = _j(d, n); return _st(p).isDirectory() ? walk(p) : p.endsWith(".tsx") ? [p] : []; });
  it("no label left that names a Student/Campus/Academic Session UUID next to a bare text input", () => {
    const bad = walk("app/admin").filter((p) => /<label[^>]*>[^<]*(Student|Campus|Academic Session|Staff User) UUID(?!s)[^<]*<\/label>\s*(?:<[a-z][^>]*>\s*)?<input/.test(_rf(p, "utf8")));
    expect(bad).toEqual([]);
  });
});
