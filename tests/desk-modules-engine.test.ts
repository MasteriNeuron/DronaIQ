import { describe, expect, it } from "vitest";
import { checkChar, classifyScan, credentialVerifyUrl, formatCredentialCode, nextScan, parseCredentialCode, publicVerifyFields } from "@/lib/modules/credentials/engine";
import { code128Svg, verifyQrSvg } from "@/lib/modules/credentials/render";
import { dueAt, effectivePriority, escalationLevel, formatTicketNo, transitionTicket, canReadTicket, isConfidential } from "@/lib/modules/complaints/engine";
import { isHighValue, isUnclaimed, matchScore, rankMatches, canHandOver, type LfItem } from "@/lib/modules/lost-found/engine";
import { directoryView, normalizeInstagram, normalizeLinkedIn, normalizeScholar, normalizeWebsite, profileCompleteness, validPassingYear } from "@/lib/modules/alumni/engine";
import { normalizeClassroomLink } from "@/lib/modules/classroom-links/engine";
import { planChannels } from "@/core/notifications/channel-plan";
import { alertsForStop, alertIdempotencyKey } from "@/lib/modules/transport-operations/alerts";

describe("credentials", () => {
  it("formats a code that parses back, and rejects a mistyped character", () => {
    const code = formatCredentialCode("student", 123);
    expect(code).toHaveLength(9);
    expect(code.startsWith("S0000123")).toBe(true);
    expect(parseCredentialCode(code)).toMatchObject({ ok: true, kind: "student", serial: 123 });
    const bad = code.slice(0, 5) + (code[5] === "9" ? "8" : "9") + code.slice(6);
    expect(parseCredentialCode(bad)).toEqual({ ok: false, reason: "bad_check" });
  });
  it("accepts what scanners send: CRLF, lower case, DQ: prefix and the verify URL", () => {
    const code = formatCredentialCode("staff", 45);
    expect(parseCredentialCode(`${code.toLowerCase()}\r\n`)).toMatchObject({ ok: true, kind: "staff" });
    expect(parseCredentialCode(`DQ:${code}`)).toMatchObject({ ok: true, serial: 45 });
    expect(parseCredentialCode(credentialVerifyUrl("https://x.dronaiq.in/", code))).toMatchObject({ ok: true, serial: 45 });
    expect(parseCredentialCode("")).toEqual({ ok: false, reason: "empty" });
    expect(parseCredentialCode("hello")).toEqual({ ok: false, reason: "bad_format" });
  });
  it("catches a swap of neighbouring digits", () => {
    expect(checkChar("S0000123")).not.toBe(checkChar("S0000132"));
  });
  it("classifies scans by status and validity dates", () => {
    const now = new Date("2026-12-09T10:00:00Z");
    expect(classifyScan(null, now)).toBe("unknown");
    expect(classifyScan({ status: "active", valid_from: null, valid_to: "2027-03-31" }, now)).toBe("valid");
    expect(classifyScan({ status: "active", valid_from: null, valid_to: "2026-12-09" }, now)).toBe("valid"); // last day still valid
    expect(classifyScan({ status: "active", valid_from: null, valid_to: "2026-12-08" }, now)).toBe("expired");
    expect(classifyScan({ status: "active", valid_from: "2026-12-10", valid_to: null }, now)).toBe("not_yet_valid");
    expect(classifyScan({ status: "lost", valid_from: null, valid_to: null }, now)).toBe("lost");
    expect(classifyScan({ status: "revoked", valid_from: null, valid_to: null }, now)).toBe("revoked");
  });
  it("treats a repeat scan within a minute as a duplicate, then flips in and out", () => {
    const t0 = new Date("2026-12-09T08:00:00Z");
    expect(nextScan(null, t0)).toEqual({ duplicate: false, direction: "in" });
    expect(nextScan({ at: t0.toISOString(), direction: "in" }, new Date(t0.getTime() + 20_000))).toEqual({ duplicate: true, direction: "in" });
    expect(nextScan({ at: t0.toISOString(), direction: "in" }, new Date("2026-12-09T14:00:00Z"))).toEqual({ duplicate: false, direction: "out" });
    expect(nextScan({ at: t0.toISOString(), direction: "out" }, new Date("2026-12-10T08:00:00Z"))).toEqual({ duplicate: false, direction: "in" });
  });
  it("public verify page shows only name, class, role and whether a photo exists", () => {
    expect(Object.keys(publicVerifyFields({ name: "A", class_label: "5-B", photo_key: "k" }))).toEqual(["name", "class_label", "role_label", "has_photo"]);
  });
  it("renders a Code 128 and a QR svg", () => {
    expect(code128Svg(formatCredentialCode("student", 1))).toContain("<svg");
    expect(verifyQrSvg("https://x.dronaiq.in/v/S00000011")).toContain("<svg");
  });
});

describe("complaints", () => {
  it("numbers tickets and sets deadlines by priority", () => {
    expect(formatTicketNo("2026-12-09", 3)).toBe("FB/2026-12-09/003");
    const t = new Date("2026-12-09T00:00:00Z");
    expect(dueAt(t, "urgent").toISOString()).toBe("2026-12-09T04:00:00.000Z");
    expect(dueAt(t, "normal").toISOString()).toBe("2026-12-12T00:00:00.000Z");
  });
  it("forces urgent for safety and bullying complaints, and never lets feedback be urgent", () => {
    expect(effectivePriority("complaint", "bullying", "low")).toBe("urgent");
    expect(effectivePriority("feedback", "food", "urgent")).toBe("normal");
    expect(effectivePriority("complaint", "fees", "high")).toBe("high");
  });
  it("only allows sensible status moves", () => {
    expect(transitionTicket("open", "acknowledged").ok).toBe(true);
    expect(transitionTicket("resolved", "in_progress").ok).toBe(true);
    expect(transitionTicket("closed", "open").ok).toBe(false);
    expect(transitionTicket("open", "closed").ok).toBe(false);
  });
  it("escalates as the deadline passes and stops once resolved", () => {
    const base = { created_at: "2026-12-09T00:00:00Z", due_at: "2026-12-10T00:00:00Z" };
    expect(escalationLevel({ ...base, status: "open" }, new Date("2026-12-09T10:00:00Z"))).toBe("none");
    expect(escalationLevel({ ...base, status: "open" }, new Date("2026-12-09T20:00:00Z"))).toBe("due_soon");
    expect(escalationLevel({ ...base, status: "open" }, new Date("2026-12-10T02:00:00Z"))).toBe("overdue");
    expect(escalationLevel({ ...base, status: "open" }, new Date("2026-12-10T13:00:00Z"))).toBe("escalated_to_principal");
    expect(escalationLevel({ ...base, status: "resolved" }, new Date("2026-12-20T00:00:00Z"))).toBe("none");
  });
  it("hides confidential tickets from everyone but the author and the principal", () => {
    expect(isConfidential("bullying")).toBe(true);
    expect(canReadTicket({ role: "admin_staff", isAuthor: false, category: "bullying" })).toBe(false);
    expect(canReadTicket({ role: "teacher", isAuthor: false, category: "fees" })).toBe(false);
    expect(canReadTicket({ role: "principal", isAuthor: false, category: "bullying" })).toBe(true);
    expect(canReadTicket({ role: "parent", isAuthor: true, category: "bullying" })).toBe(true);
  });
});

describe("lost and found", () => {
  const lost: LfItem = { kind: "lost", category: "bottle", title: "Blue steel water bottle", colour: "Blue", location: "playground", happened_on: "2026-12-05", name_tag: "Riya S" };
  const found: LfItem = { kind: "found", category: "bottle", title: "steel bottle", colour: "blue", location: "playground", happened_on: "2026-12-06", name_tag: "Riya S" };
  it("scores a good match high and a different category as zero", () => {
    expect(matchScore(lost, found)).toBeGreaterThanOrEqual(80);
    expect(matchScore(lost, { ...found, category: "bag" })).toBe(0);
    expect(matchScore(found, lost)).toBe(0);
  });
  it("ranks candidates and drops weak ones", () => {
    const r = rankMatches(lost, [{ ...found, name_tag: null, colour: "red", title: "pencil case", location: "library", happened_on: "2026-08-01" }, found]);
    expect(r[0]!.index).toBe(1);
  });
  it("keeps jewellery and electronics with the office, and expires old found items", () => {
    expect(isHighValue("jewellery")).toBe(true);
    expect(isHighValue("bottle")).toBe(false);
    expect(isUnclaimed({ kind: "found", status: "open", happened_on: "2026-08-01" }, new Date("2026-12-09"))).toBe(true);
    expect(isUnclaimed({ kind: "found", status: "returned", happened_on: "2026-08-01" }, new Date("2026-12-09"))).toBe(false);
  });
  it("only office staff may hand over, and only after verifying the claimant", () => {
    expect(canHandOver({ role: "teacher", highValue: false, claimantVerified: true }).ok).toBe(false);
    expect(canHandOver({ role: "admin_staff", highValue: false, claimantVerified: false }).ok).toBe(false);
    expect(canHandOver({ role: "admin_staff", highValue: true, claimantVerified: true }).ok).toBe(true);
  });
});

describe("alumni", () => {
  it("cleans LinkedIn, Instagram and Google Scholar input", () => {
    expect(normalizeLinkedIn("riya-sharma")).toEqual({ ok: true, url: "https://www.linkedin.com/in/riya-sharma" });
    expect(normalizeLinkedIn("https://in.linkedin.com/in/riya-sharma?trk=x")).toEqual({ ok: true, url: "https://www.linkedin.com/in/riya-sharma" });
    expect(normalizeLinkedIn("https://evil.com/in/riya").ok).toBe(false);
    expect(normalizeLinkedIn("")).toEqual({ ok: true, url: null });
    expect(normalizeInstagram("@riya.s")).toEqual({ ok: true, url: "https://www.instagram.com/riya.s/" });
    expect(normalizeInstagram("https://instagram.com/riya.s/?hl=en")).toEqual({ ok: true, url: "https://www.instagram.com/riya.s/" });
    expect(normalizeInstagram("https://example.com/riya").ok).toBe(false);
    expect(normalizeScholar("https://scholar.google.com/citations?user=AbC123xYz_-&hl=en")).toEqual({ ok: true, url: "https://scholar.google.com/citations?user=AbC123xYz_-" });
    expect(normalizeScholar("https://scholar.google.com/citations?hl=en").ok).toBe(false);
    expect(normalizeWebsite("riya.dev")).toEqual({ ok: true, url: "https://riya.dev" });
    expect(normalizeWebsite("javascript:alert(1)").ok).toBe(false);
  });
  it("validates passing year and scores completeness", () => {
    expect(validPassingYear(2019, new Date("2026-12-09"))).toBe(true);
    expect(validPassingYear(1900)).toBe(false);
    expect(profileCompleteness({ full_name: "R" })).toBe(10);
    expect(profileCompleteness({ full_name: "R", passing_year: 2019, city: "Pune", occupation: "employed", organisation: "X", designation: "Eng", achievements: "a", photo_key: "k", linkedin_url: "https://www.linkedin.com/in/r1" })).toBe(100);
  });
  it("directory shows only verified alumni who agreed, and never phone or email", () => {
    const rows = [
      { full_name: "A", directory_consent: true, status: "verified", phone: "999", email: "a@x.in" },
      { full_name: "B", directory_consent: false, status: "verified" },
      { full_name: "C", directory_consent: true, status: "pending" },
    ];
    const v = directoryView(rows);
    expect(v.map((r) => r.full_name)).toEqual(["A"]);
    expect(JSON.stringify(v)).not.toMatch(/999|a@x\.in/);
  });
});

describe("classroom links", () => {
  it("allows only Google Classroom, Meet, Drive and Forms over https", () => {
    expect(normalizeClassroomLink("classroom.google.com/c/ABC123")).toMatchObject({ ok: true, kind: "classroom" });
    expect(normalizeClassroomLink("https://meet.google.com/abc-defg-hij")).toMatchObject({ ok: true, kind: "meet" });
    expect(normalizeClassroomLink("http://classroom.google.com/c/x").ok).toBe(false);
    expect(normalizeClassroomLink("https://evil.com/classroom.google.com").ok).toBe(false);
    expect(normalizeClassroomLink("https://classroom.google.com.evil.com/x").ok).toBe(false);
    expect(normalizeClassroomLink("https://user:pw@classroom.google.com/x").ok).toBe(false);
  });
});

describe("notification channel plan", () => {
  const all = { pushSubscribed: true, whatsappOptIn: true, smsOptIn: true, whatsappAvailable: true, smsAvailable: true };
  it("routine updates stay free when the parent has push", () => {
    expect(planChannels("routine", all).primary).toEqual(["in_app"]);
    expect(planChannels("routine", { ...all, pushSubscribed: false }).primary).toEqual(["in_app", "whatsapp"]);
  });
  it("important goes to WhatsApp with SMS as the fallback", () => {
    expect(planChannels("important", all)).toEqual({ primary: ["in_app", "whatsapp"], fallback: ["sms"] });
    expect(planChannels("important", { ...all, whatsappAvailable: false })).toEqual({ primary: ["in_app", "sms"], fallback: [] });
  });
  it("critical uses every working channel at once", () => {
    expect(planChannels("critical", all).primary).toEqual(["in_app", "whatsapp", "sms"]);
    expect(planChannels("critical", { ...all, whatsappOptIn: false }).primary).toEqual(["in_app", "sms"]);
  });
});

describe("bus alerts", () => {
  const stops = [1, 2, 3, 4].map((n) => ({ id: `s${n}`, sequence: n, name: `Stop ${n}` }));
  it("alerts the reached stop and the next one", () => {
    expect(alertsForStop(stops, 2).map((a) => [a.stopId, a.kind])).toEqual([["s2", "arrived"], ["s3", "approaching"]]);
    expect(alertsForStop(stops, 4).map((a) => a.stopId)).toEqual(["s4"]);
    expect(alertsForStop(stops, 9)).toEqual([]);
  });
  it("a double tap makes the same idempotency key", () => {
    expect(alertIdempotencyKey("t1", "s2", "arrived", "kid")).toBe(alertIdempotencyKey("t1", "s2", "arrived", "kid"));
  });
});
