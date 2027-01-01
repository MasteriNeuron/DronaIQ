import { describe, expect, it } from "vitest";
import { classText } from "@/components/library/shared";

describe("library class label", () => {
  it("adds Class only when missing", () => {
    expect(classText("8")).toBe("Class 8");
    expect(classText("Class 8")).toBe("Class 8");
    expect(classText("  class 10 ")).toBe("class 10");
    expect(classText("Nursery")).toBe("Class Nursery");
  });
});
