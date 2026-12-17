import { describe, expect, it } from "vitest";
import { parseSectionNames } from "@/lib/academics/sectionNames";

/** What a principal types when adding sections (12A to 12H, or the school's own names). */
const names = (s: string) => { const r = parseSectionNames(s); if (!r.ok) throw new Error(r.message); return r.names; };

describe("section names", () => {
  it("expands letter ranges", () => {
    expect(names("A-H")).toEqual(["A", "B", "C", "D", "E", "F", "G", "H"]);
    expect(names("c to e")).toEqual(["C", "D", "E"]);
    expect(names("A–C")).toEqual(["A", "B", "C"]);
  });
  it("keeps the school's own names and commas", () => {
    expect(names("Ganga, Yamuna,Kaveri")).toEqual(["Ganga", "Yamuna", "Kaveri"]);
    expect(names("Science-1, Commerce (B)")).toEqual(["Science-1", "Commerce (B)"]);
    expect(names("गंगा, यमुना")).toEqual(["गंगा", "यमुना"]);
  });
  it("upper-cases single letters and drops repeats", () => {
    expect(names("a, b, A, B-C")).toEqual(["A", "B", "C"]);
  });
  it("expands number ranges", () => expect(names("1-4")).toEqual(["1", "2", "3", "4"]));
  it("refuses empty, backwards, too long and odd input", () => {
    for (const bad of ["", " , ", "H-A", "ThisNameIsWayTooLongForASection", "<script>", "A-Z, 1-9"]) expect(parseSectionNames(bad).ok).toBe(false);
  });
});
