import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { DEFAULT_ASSISTANT_NAME, DEFAULT_NAME_FACE, NAME_FACE_COUNT, NAME_FACE_GROUPS, isNameFaceKey, nameFaceByKey, nameFaces } from "@/lib/aira/name-faces";
import { resolveAvatar } from "@/lib/aira/avatars";
import { DEFAULT_SETTINGS } from "@/lib/aira/server";

const KEY_SHAPE = /^(dronaiq|custom|[mfc](0[1-9]|10)|nf-[a-z]{2,12})$/;

describe("assistant name faces", () => {
  const faces = nameFaces();

  it("has 295 unique names, sorted A to Z, each in a known group", () => {
    expect(NAME_FACE_COUNT).toBe(295);
    expect(faces).toHaveLength(295);
    const lower = faces.map((f) => f.name.toLowerCase());
    expect(new Set(lower).size).toBe(295);
    expect([...lower].sort((a, b) => a.localeCompare(b))).toEqual(lower);
    const groups = new Set(NAME_FACE_GROUPS.map((g) => g.id));
    for (const f of faces) expect(groups.has(f.group), f.name).toBe(true);
  });

  it("gives every face a key the database accepts", () => {
    for (const f of faces) {
      expect(f.key, f.name).toMatch(KEY_SHAPE);
      expect(isNameFaceKey(f.key)).toBe(true);
    }
    const sql = readFileSync("supabase/migrations/20261211000049_assistant_name_faces.sql", "utf8");
    expect(sql).toContain("nf-[a-z]{2,12}");
    expect(isNameFaceKey("nf-nobody")).toBe(false);
  });

  it("draws safe, self-contained SVGs with unique gradient ids", () => {
    const ids = new Set<string>();
    for (const f of faces) {
      expect(f.svg.startsWith('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">')).toBe(true);
      expect(f.svg).not.toMatch(/<script|on[a-z]+=|style=|href=|javascript:/i);
      const id = /linearGradient id="([^"]+)"/.exec(f.svg)![1]!;
      expect(ids.has(id), id).toBe(false);
      ids.add(id);
    }
  });

  it("resolves a name face to a data URI and defaults to Vidya", () => {
    expect(resolveAvatar("nf-surya")).toMatch(/^data:image\/svg\+xml/);
    expect(nameFaceByKey(DEFAULT_NAME_FACE)?.name).toBe(DEFAULT_ASSISTANT_NAME);
    expect(DEFAULT_SETTINGS.assistant_name).toBe("Vidya");
    expect(DEFAULT_SETTINGS.avatar_key).toBe("nf-vidya");
  });
});
