import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { IDLE_ASK_MS, IDLE_CLOSE_MS, idleStep, isStale } from "@/lib/aira/idle";
import { personalKind } from "@/lib/aira/personal";
import { answer, buildIndex } from "@/lib/aira/engine";
import { samplePack } from "@/lib/aira/sample";
import { requestReference } from "@/lib/aira/server";

describe("Aira: idle chats close themselves", () => {
  const t0 = 1_000_000;
  it("asks after 3 minutes without a reply, closes 2 minutes after asking", () => {
    expect(IDLE_ASK_MS).toBe(180_000); expect(IDLE_CLOSE_MS).toBe(120_000);
    expect(idleStep(t0 + IDLE_ASK_MS - 1, t0, null, true)).toBe("none");
    expect(idleStep(t0 + IDLE_ASK_MS, t0, null, true)).toBe("ask");
    const asked = t0 + IDLE_ASK_MS;
    expect(idleStep(asked + IDLE_CLOSE_MS - 1, t0, asked, true)).toBe("none");
    expect(idleStep(asked + IDLE_CLOSE_MS, t0, asked, true)).toBe("close");
  });
  it("never runs with no chat, or while an answer or the request form is in progress", () => {
    expect(idleStep(t0 + 10 * IDLE_ASK_MS, t0, null, false)).toBe("none");
    expect(idleStep(t0 + 10 * IDLE_ASK_MS, t0, null, true, true)).toBe("none");
  });
  it("never resumes an old chat: a saved chat older than ask + close is dropped", () => {
    expect(isStale(t0, t0 + IDLE_ASK_MS + IDLE_CLOSE_MS)).toBe(true);
    expect(isStale(t0, t0 + 60_000)).toBe(false);
    expect(isStale(undefined, t0)).toBe(true); // chats saved before this change carry no time
  });
});

describe("Aira: questions about one person's own records", () => {
  it("are spotted in English, Hindi and Hinglish", () => {
    expect(personalKind("What is the pending fee for my son?")).toBe("fees");
    expect(personalKind("I want to raise a complaint about the bus driver")).toBe("complaint");
    expect(personalKind("status of my ticket")).toBe("general");
    expect(personalKind("मेरे बच्चे की फ़ीस बकाया कितनी है")).toBe("fees");
    expect(personalKind("मुझे शिकायत करनी है")).toBe("complaint");
    expect(personalKind("my daughter's attendance this month")).toBe("general");
  });
  it("leave general questions alone", () => {
    for (const q of ["What are the fees for Class 5?", "fees for my son in class 3", "What is our school timing?", "When does admission start?", "Is there a bus to Malviya Nagar?", "मेरा सवाल प्रवेश के बारे में है"])
      expect(personalKind(q), q).toBeNull();
  });
  it("get no school data: the answer asks for details and offers a request to the school", () => {
    const pack = samplePack();
    const a = answer(pack, buildIndex(pack), "What is the pending fee for my son?", "public");
    expect(a.topic).toBe("personal");
    expect(a.sources).toEqual([]);
    expect(a.text).toMatch(/never show a child's details/);
    if (pack.handover) expect(a.blocks[0]).toEqual({ type: "handover", reason: "personal", kind: "fees" });
    const hi = answer(pack, buildIndex(pack), "मुझे शिकायत करनी है", "public", { lang: "hi" });
    expect(hi.text).toMatch(/निजी जानकारी/);
    expect(answer(pack, buildIndex(pack), "my child's attendance", "parent").text).toMatch(/dashboard/);
  });
  it("give the parent a short reference made from the request's own id", () => {
    expect(requestReference("3f2a9c1e-77aa-4c1b-9e2f-0123456789ab")).toBe("R-3F2A9C1E");
  });
});

describe("Aira chat window", () => {
  const src = readFileSync("components/aira/AiraPanel.tsx", "utf8");
  it("has End chat and New chat in the chat header, with a confirmation, and an idle question", () => {
    expect(src).toContain('aria-label={t(lang, "End chat", "चैट समाप्त करें")}');
    expect(src).toContain('aria-label={t(lang, "New chat", "नई चैट")}');
    expect(src).toContain('className="aira-endbar"');
    expect(src).toContain('className="aira-idle"');
    expect(src).toContain('endChat("idle")');
  });
  it("asks for email and what the person needs on a personal request", () => {
    expect(src).toContain('<input name="email" type="email"');
    expect(src).toMatch(/personal\s*\?\s*<label>\{t\(lang, "What do you need help with\?"/);
  });
  it("shows the tricolour as a ribbon, not the national flag", () => {
    const css = readFileSync("public/aira/aira.css", "utf8");
    expect(css).toContain("#ff9933");
    expect(css).toContain("#138808");
    expect(css).toMatch(/prefers-reduced-motion:reduce\)\{\.aira-root \.aira-tricolour::after/);
    expect(src).not.toMatch(/chakra/i);
  });
});
