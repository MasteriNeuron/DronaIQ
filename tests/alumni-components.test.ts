import { describe, expect, it } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { AlumniJoinForm } from "@/components/alumni/AlumniJoinForm";
import { AlumniDirectory, type DirectoryRow } from "@/components/alumni/AlumniDirectory";

const row = (o: Partial<DirectoryRow> = {}): DirectoryRow => ({ full_name: "Asha Verma", passing_year: 2012, city: "Jaipur", country: "India", occupation: "employed", organisation: "Acme", designation: "Engineer", institution: null, field_or_course: null, achievements: null, linkedin_url: "https://www.linkedin.com/in/asha-verma", instagram_url: null, scholar_url: null, website_url: null, ...o });

describe("alumni form", () => {
  const html = renderToStaticMarkup(h(AlumniJoinForm, { firstYear: 1950, lastYear: 2026, schoolName: "Demo School" }));
  it("asks for the profile links, in English and Hindi, and has a hidden trap field", () => {
    for (const t of ["LinkedIn", "Instagram", "Google Scholar", "लिंक्डइन", "name=\"company_url\"", "tabindex=\"-1\""]) expect(html).toContain(t);
  });
  it("never lets the page pick the school: no tenant field in the form", () => {
    expect(html).not.toMatch(/name="(tenant|tenant_id|school)/);
  });
  it("lists years newest first, and has no inline style (the CSP forbids it)", () => {
    expect(html.indexOf(">2026<")).toBeLessThan(html.indexOf(">2025<"));
    expect(html).not.toMatch(/\sstyle=/);
  });
  it("asks for consent separately and says phone and email are never shown", () => {
    expect(html).toContain("name=\"directory_consent\"");
    expect(html).toContain("never shown");
  });
});

describe("alumni directory", () => {
  it("shows links that open safely, and only the links the person gave", () => {
    const out = renderToStaticMarkup(h(AlumniDirectory, { rows: [row()] }));
    expect(out).toContain("https://www.linkedin.com/in/asha-verma");
    expect(out).toContain("noopener noreferrer nofollow");
    expect(out).not.toContain("Instagram");
    expect(out).toContain("Batch of 2012 · Jaipur, India");
  });
  it("has a friendly empty state", () => {
    expect(renderToStaticMarkup(h(AlumniDirectory, { rows: [] }))).toContain("No alumni are listed yet");
  });
});
