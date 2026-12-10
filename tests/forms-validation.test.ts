import { describe, expect, it } from "vitest";
import { checkEmail, looksLikeKeyboardMash } from "@/lib/forms/email";
import { checkPhone, splitE164 } from "@/lib/forms/phone";
import { checkPersonName, checkSchoolName } from "@/lib/forms/name";
import { checkIndianPin, sameDistrict, statesForPin } from "@/lib/forms/india-pin";

describe("email", () => {
  it("accepts real addresses at known providers and at a school's own domain", () => {
    expect(checkEmail("Priya.Sharma@Gmail.com")).toMatchObject({ ok: true, value: "priya.sharma@gmail.com", known: true });
    expect(checkEmail("principal@rediffmail.com")).toMatchObject({ ok: true, known: true });
    expect(checkEmail("principal@dpsagra.edu.in")).toMatchObject({ ok: true, known: false, domain: "dpsagra.edu.in" });
  });
  it("catches the junk the VidyaOne form accepted (fdghh@gmail.com, dfdsf@gmail.com)", () => {
    expect(checkEmail("fdghh@gmail.com").ok).toBe(false);
    expect(checkEmail("asdfg@gmail.com").ok).toBe(false);
    expect(checkEmail("test@gmail.com").ok).toBe(false);
    expect(checkEmail("aaaaa@gmail.com").ok).toBe(false);
    expect(looksLikeKeyboardMash("fdghh")).toBe(true);
    expect(looksLikeKeyboardMash("rahul")).toBe(false);
  });
  it("offers the fix for a mistyped provider", () => {
    const r = checkEmail("rahul.verma@gmial.com");
    expect(r).toMatchObject({ ok: false, suggestion: "rahul.verma@gmail.com" });
  });
  it("refuses throwaway, example and malformed addresses", () => {
    expect(checkEmail("rahul@mailinator.com").ok).toBe(false);
    expect(checkEmail("rahul@example.com").ok).toBe(false);
    expect(checkEmail("rahul@gmail").ok).toBe(false);
    expect(checkEmail("rahul..v@gmail.com").ok).toBe(false);
    expect(checkEmail("").ok).toBe(false);
  });
});

describe("phone", () => {
  it("stores Indian numbers as E.164, however they are typed", () => {
    for (const v of ["98110 45678", "098110 45678", "+91 98110-45678", "919811045678"]) expect(checkPhone(v, "IN")).toMatchObject({ ok: true, value: "+919811045678", country: "IN" });
  });
  it("refuses a Bangladesh code with an Indian number, as in the screenshot", () => {
    const r = checkPhone("+880 9986456545", "IN");
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toContain("Bangladesh");
  });
  it("follows each country's rules", () => {
    expect(checkPhone("50 123 4567", "AE")).toMatchObject({ ok: true, value: "+971501234567" });
    expect(checkPhone("3312 3456", "QA")).toMatchObject({ ok: true, value: "+97433123456" });
    expect(checkPhone("9811045678", "AE").ok).toBe(false); // 10 digits is India, not the UAE
    expect(checkPhone("+971501234567", "IN")).toMatchObject({ ok: true, country: "AE" }); // a pasted +971 switches the country
    expect(checkPhone("5811045678", "IN").ok).toBe(false); // Indian mobiles start 6-9
  });
  it("refuses numbers nobody owns", () => {
    for (const v of ["9999999999", "9876543210", "6666666666", "9000000000"]) expect(checkPhone(v, "IN").ok).toBe(false);
  });
  it("splits a stored number back into flag and digits", () => {
    expect(splitE164("+919811045678")).toEqual({ country: "IN", national: "9811045678" });
  });
});

describe("names", () => {
  it("accepts real names in any script and refuses placeholders", () => {
    expect(checkPersonName("Rama Devi").ok).toBe(true);
    expect(checkPersonName("राम कुमार").ok).toBe(true);
    expect(checkPersonName("D'Souza").ok).toBe(true);
    expect(checkPersonName("asdf").ok).toBe(false);
    expect(checkPersonName("test").ok).toBe(false);
    expect(checkPersonName("R4hul").ok).toBe(false);
  });
  it("needs a school name in words", () => {
    expect(checkSchoolName("St. Mary's Convent School").ok).toBe(true);
    expect(checkSchoolName("D.A.V. Public School (No. 2)").ok).toBe(true);
    expect(checkSchoolName("12345").ok).toBe(false);
    expect(checkSchoolName("", { optional: true }).ok).toBe(true);
  });
});

describe("India PIN against state", () => {
  it("knows which state a PIN can be in", () => {
    expect(statesForPin("282001")).toContain("Uttar Pradesh");
    expect(statesForPin("110001")).toEqual(["Delhi"]);
    expect(statesForPin("403001")).toEqual(["Goa"]);
    expect(statesForPin("012345")).toBeNull();
    expect(statesForPin("912345")).toBeNull();
  });
  it("refuses Agra (Uttar Pradesh) with PIN 536332 from the screenshot", () => {
    const r = checkIndianPin("536332", "Uttar Pradesh");
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toContain("Andhra Pradesh");
    expect(checkIndianPin("282001", "Uttar Pradesh").ok).toBe(true);
  });
  it("matches district names the way people write them", () => {
    expect(sameDistrict("Agra", "agra district")).toBe(true);
    expect(sameDistrict("East Godavari", "East Godavari.")).toBe(true);
    expect(sameDistrict("Agra", "Mathura")).toBe(false);
  });
});
