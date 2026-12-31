import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { categorySave } from "@/lib/modules/cafeteria/schemas";

const api = readFileSync("app/admin/(console)/cafeteria/_lib/api.ts", "utf8");

describe("cafeteria client accepts the bare-array list responses the API sends", () => {
  it("has the asList normaliser and wraps every list read", () => {
    expect(api).toContain("function asList<T>");
    for (const key of ["categories", "items", "entries", "recipes", "productions", "plans", "enrollments", "issues", "shifts", "orders", "refunds", "charges", "documents"]) {
      expect(api, key).toContain(`asList(r, "${key}")`);
    }
  });
  it("facility and hostel lists accept an array", () => {
    expect(api).toMatch(/Array\.isArray\(raw\) \? \{ facilities: raw \}/);
    expect(api).toMatch(/Array\.isArray\(raw\) \? \{ hostels: raw \}/);
  });
});

describe("category input matches the database", () => {
  it("accepts active/retired only and lowercase codes", () => {
    expect(categorySave.safeParse({ code: "snacks", name: "Snacks", status: "retired" }).success).toBe(true);
    expect(categorySave.safeParse({ code: "snacks", name: "Snacks", status: "archived" }).success).toBe(false);
    expect(categorySave.safeParse({ code: "SNK", name: "Snacks" }).success).toBe(false);
  });
  it("a new item needs a category, in the service and in the form", () => {
    expect(readFileSync("lib/modules/cafeteria/service.ts", "utf8")).toContain("Choose a category for a new item.");
    const ui = readFileSync("app/admin/(console)/cafeteria/menus/MenusConsole.tsx", "utf8");
    expect(ui).not.toContain("Uncategorized");
  });
});
