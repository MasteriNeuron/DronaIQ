import { describe, expect, it } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { AdmitCard, IdCardBack, IdCardBatch, IdCardFront } from "@/components/cards";
import { SAMPLE_BRAND, sampleAdmitCard, sampleIdCard } from "@/components/cards/samples";

describe("ID card", () => {
  const data = sampleIdCard();
  it("front shows school, role in both languages, name, class, admission number, validity", () => {
    const html = renderToStaticMarkup(h(IdCardFront, { data: data }));
    for (const t of ["Sample Public School", "नमूना पब्लिक स्कूल", "Student · विद्यार्थी", "Aarav Singh", "Class 7 · Section B", "2024/0183", "Valid till 31 Mar 2027"]) expect(html).toContain(t);
  });
  it("blood group appears only when the parent opted in", () => {
    expect(renderToStaticMarkup(h(IdCardFront, { data: data }))).toContain("B+");
    expect(renderToStaticMarkup(h(IdCardFront, { data: { ...data, bloodGroup: null } }))).not.toContain("Blood group");
  });
  it("back carries the QR, barcode, card number, school contact and return line; the QR holds no personal data", () => {
    const html = renderToStaticMarkup(h(IdCardBack, { data: data }));
    expect(html).toContain("<svg");
    expect(html).toContain(`Card no. ${data.cardNo}`);
    expect(html).toContain("If found, please return to the school office.");
    expect(html).toContain("यदि मिले तो");
    const printed = html.replace(/<svg[\s\S]*?<\/svg>/g, "").replace(/<[^>]+>/g, " ");
    expect(printed).not.toContain("Aarav"); // nothing personal is printed on the back
    expect(data.qrSvg).not.toContain("Aarav");
  });
  it("school colours flow through as variables", () => {
    const html = renderToStaticMarkup(h(IdCardFront, { data: sampleIdCard({ ...SAMPLE_BRAND, theme: "evergreen-heritage" }) }));
    expect(html).toContain('data-card-theme="evergreen-heritage"');
    expect(html).not.toContain("style=");
  });
  it("batch makes a front page and a back page per nine cards", () => {
    const cards = Array.from({ length: 11 }, (_, i) => ({ ...data, name: `S${i}`, cardNo: `S${String(i).padStart(7, "0")}X` }));
    const html = renderToStaticMarkup(h(IdCardBatch, { cards: cards }));
    expect(html.match(/aria-label="ID card front/g)).toHaveLength(11);
    expect(html.match(/aria-label="ID card back/g)).toHaveLength(11);
  });
});

describe("admit card", () => {
  it("shows exam, student details, papers and signature boxes", () => {
    const html = renderToStaticMarkup(h(AdmitCard, { data: sampleAdmitCard() }));
    for (const t of ["ADMIT CARD", "प्रवेश पत्र", "Half-Yearly Examination 2026–27", "Aarav Singh", "07B-23", "Mathematics", "Class teacher", "Principal · प्राचार्य", "Instructions · निर्देश"]) expect(html).toContain(t);
  });
  it("seat and room columns render only when seat data exists", () => {
    const withSeat = renderToStaticMarkup(h(AdmitCard, { data: sampleAdmitCard(SAMPLE_BRAND, true) }));
    expect(withSeat).toContain(">SEAT<");
    expect(withSeat).toContain("A-14");
    const without = renderToStaticMarkup(h(AdmitCard, { data: sampleAdmitCard(SAMPLE_BRAND, false) }));
    expect(without).not.toContain(">SEAT<");
    expect(without).not.toContain(">ROOM<");
  });
});
