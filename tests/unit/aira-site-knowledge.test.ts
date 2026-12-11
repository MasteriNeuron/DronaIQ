import { describe, expect, it } from "vitest";
import { answer, buildIndex, type KnowledgePack } from "@/lib/aira/engine";
import { factsFromSiteBlocks, noticesFromSiteBlocks, type SiteBlockRow } from "@/lib/aira/site-facts";

// The demo school's published website, trimmed: what the assistant must be able to answer from on day one.
const BLOCKS: SiteBlockRow[] = [
  { block_type: "header", enabled: true, content: { announcements: [{ en: "Parent–teacher meeting on Saturday" }] } },
  { block_type: "notice_board", enabled: true, content: { notices: [
    { id: "n1", date: "2026-12-09", title: { en: "Admissions open for 2027–28: Nursery to IX" }, pinned: true, category: "Admissions", url: "https://example.com/admissions.pdf" },
    { id: "n2", date: "2026-12-07", title: { en: "Class X pre-board exam date sheet" }, category: "Exams", classes: ["X"] },
    { id: "n3", date: "2026-12-05", title: "Winter vacation schedule", category: "Holidays" },
  ] } },
  { block_type: "footer", enabled: true, content: { transport: { summary: { en: "GPS-tracked buses with trained attendants on every route." }, safetyPoints: [{ en: "CCTV in every bus" }] } } },
  { block_type: "hero", enabled: true, content: { headline: { en: "Where curiosity becomes character" }, stats: [{ label: { en: "Student–Teacher Ratio" }, value: "25:1" }, { label: { en: "Board Results" }, value: "100%" }] } },
  { block_type: "faculty", enabled: true, content: { members: [{ name: "Mr. Anil Verma", role: "Vice Principal", subject: "Physics" }], toppers: [{ exam: "Class X", name: "Vihaan S.", year: "2026", score: "99.0%" }] } },
];
const NOW = new Date("2026-12-11T09:00:00Z");
const pack: KnowledgePack = {
  tenantId: "t", schoolName: "Drona Public School", assistantName: "Vidya", handover: true, leadCapture: false, builtAt: 0,
  contact: { phone: "+911414000000", address: "Sector 12, Vidyadhar Nagar, Jaipur" },
  facts: factsFromSiteBlocks(BLOCKS, []), notices: noticesFromSiteBlocks(BLOCKS, NOW), events: [], passages: [],
};
const index = buildIndex(pack);
const ask = (q: string) => answer(pack, index, q, "public", { now: NOW });

describe("assistant answers from the school's published website", () => {
  it("lists the latest notices for 'what is recent notice'", () => {
    const a = ask("what is recent notice");
    expect(a.topic).toBe("notices");
    expect(a.blocks.filter((b) => b.type === "notice").length).toBeGreaterThan(1);
    expect(JSON.stringify(a.blocks)).toContain("Admissions open for 2027");
  });
  it("finds the one notice that matches ('notice about pre-board')", () => {
    const a = ask("any notice about pre-board");
    expect(a.blocks).toHaveLength(1);
    expect(JSON.stringify(a.blocks)).toContain("pre-board");
  });
  it("answers transport, results, teachers and 'about the school' from website blocks", () => {
    expect(ask("do you have bus facility").text).toContain("GPS-tracked buses");
    expect(ask("what are the board results and toppers").text).toContain("Vihaan");
    expect(ask("who are the teachers and faculty").text).toContain("Anil Verma");
    expect(ask("tell me about the school").text).toContain("25:1");
  });
  it("never uses a website holiday notice to say the school is closed", () => {
    expect(JSON.stringify(ask("is school open tomorrow").blocks)).not.toContain("Winter vacation");
  });
  it("varies the 'I don't know' wording and suggests the notices", () => {
    const texts = new Set(["swimming pool size", "hostel warden name", "canteen menu today", "school anthem lyrics", "number of trees on campus"].map((q) => ask(q).text));
    expect(texts.size).toBeGreaterThan(1);
    expect(ask("swimming pool size").suggestions).toContain("Latest notices");
  });
  it("says plainly when there are no notices", () => {
    const empty = { ...pack, notices: [] };
    const a = answer(empty, buildIndex(empty), "latest notices", "public", { now: NOW });
    expect(a.text).toContain("no current notices");
  });
});
