import { describe, expect, it } from "vitest";
import { classText } from "@/lib/text/classLabel";

describe("library class label", () => {
  it("adds Class only when missing", () => {
    expect(classText("8")).toBe("Class 8");
    expect(classText("Class 8")).toBe("Class 8");
    expect(classText("  class 10 ")).toBe("class 10");
    expect(classText("Nursery")).toBe("Class Nursery");
  });
});

import { renderCertificateTemplate, DEFAULT_CERTIFICATE_TEMPLATES } from "@/lib/modules/certificates/engine";

describe("certificate class wording", () => {
  const vars = { student_name: "A B", admission_no: "1", academic_year: "2026-27", issue_date: "1 Jan 2027", serial_no: "TC/1" };
  it("never prints Class Class", () => {
    const a = renderCertificateTemplate(DEFAULT_CERTIFICATE_TEMPLATES.tc, { ...vars, class_label: "Class 8" });
    const b = renderCertificateTemplate(DEFAULT_CERTIFICATE_TEMPLATES.tc, { ...vars, class_label: "8" });
    expect(a).toContain("student of Class 8 during");
    expect(b).toContain("student of Class 8 during");
    expect(a).not.toMatch(/Class\s+Class/i);
  });
});
