import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { cleanContent, wrapSingles } from "@/components/hq/SiteContentEditor";
import { blockSchemas, BLOCK_TYPES, type BlockType } from "@/lib/site/blocks";
import { SECTION_FIELDS, SINGLE_OBJECT, type Field } from "@/lib/site/editor/fields";
import { demoCbseInput } from "@/lib/provisioning/demo";

const ROOT = join(__dirname, "..");
const src = (f: string) => readFileSync(join(ROOT, f), "utf8");

/** The keys of a zod object, looking through optional/default wrappers and arrays. */
function shapeOf(t: z.ZodTypeAny): Record<string, z.ZodTypeAny> | null {
  let x: z.ZodTypeAny = t;
  for (let i = 0; i < 6; i++) {
    const d = (x as unknown as { _def: Record<string, unknown> })._def;
    if (x instanceof z.ZodObject) return x.shape as Record<string, z.ZodTypeAny>;
    if (x instanceof z.ZodArray) { x = (x as z.ZodArray<z.ZodTypeAny>).element; continue; }
    const inner = (d.innerType ?? d.schema ?? (d as { type?: z.ZodTypeAny }).type) as z.ZodTypeAny | undefined;
    if (!inner || typeof inner !== "object") return null;
    x = inner;
  }
  return null;
}
function covers(fields: Field[], shape: Record<string, z.ZodTypeAny>, path: string, missing: string[]) {
  for (const [k, t] of Object.entries(shape)) {
    const f = fields.find((x) => x.k === k);
    if (!f) { missing.push(`${path}.${k}`); continue; }
    if (f.t === "items") { const s = shapeOf(t); if (s) covers(f.of, s, `${path}.${k}`, missing); }
  }
}

describe("Founder HQ website content editor", () => {
  it("has a field for every piece of every section, so saving never drops content", () => {
    const missing: string[] = [];
    for (const t of BLOCK_TYPES) covers(SECTION_FIELDS[t], blockSchemas[t].shape as Record<string, z.ZodTypeAny>, t, missing);
    expect(missing).toEqual([]);
  });

  it("round-trips real school content (the demo school) through the form unchanged", () => {
    const demo = demoCbseInput(Date.UTC(2026, 11, 1));
    const blocks = [...(demo.overrides?.globalBlocks ?? []), ...(demo.overrides?.pages ?? []).flatMap((p) => p.blocks ?? [])];
    let n = 0;
    for (const b of blocks) {
      const t = b.block_type as BlockType;
      const parsed = blockSchemas[t].parse(b.content);
      const single = new Set([...SINGLE_OBJECT].filter((s) => s.startsWith(`${t}.`)));
      const back = cleanContent(SECTION_FIELDS[t], wrapSingles(SECTION_FIELDS[t], parsed as Record<string, unknown>, single, t), single, t);
      expect(blockSchemas[t].parse(back), t).toEqual(parsed);
      n++;
    }
    expect(n).toBeGreaterThan(5);
  });

  it("is for the DronaIQ team only, audited, and keeps student photos private without consent", () => {
    const sql = src("supabase/migrations/20261211000053_hq_site_content.sql");
    for (const fn of ["hq_set_site_block", "hq_add_media", "hq_update_media", "hq_delete_media"]) {
      expect(sql).toMatch(new RegExp(`function public\\.${fn}[\\s\\S]*?is_platform_admin\\(p_actor\\)`));
      expect(sql).toContain(`revoke all on function public.${fn}(`);
    }
    expect(sql.match(/private\.audit\(/g)?.length).toBe(4);
    expect(sql).toContain("not coalesce(p_contains_students, true) or coalesce(p_consent, false)");
    const actions = src("app/hq/schools/[id]/website/actions.ts");
    expect(actions.match(/await requireHqPermission\("hq:site\.edit"\)/g)?.length).toBe(4);
    expect(actions).toContain("blockSchemas[base.data.blockType].safeParse(json)");
    const route = src("app/api/v1/hq/media/upload-url/route.ts");
    expect(route).toContain("requireHqPermissionApi");
    expect(route).toContain("isSameOriginWrite");
    // Slice 2B.1: the team can no longer mint public upload links; the route answers 410 and never touches storage.
    expect(route).toContain("status: 410");
    expect(route).not.toContain("presignUpload");
    expect(route).not.toContain('visibility: "public"');
    for (const f of ["components/hq/SiteContentEditor.tsx", "components/hq/PhotoLibrary.tsx", "app/hq/schools/[id]/website/page.tsx"]) expect(src(f)).not.toContain("style={{");
  });
});

describe("photo keys", () => {
  it("refuses a key that climbs out of the school's folder, in the action's key lookup and in the database", () => {
    // Slice 2B.1: the action no longer trusts the key; it must resolve to a registered asset of THIS school (resolveAssetByKey refuses traversal).
    const act = readFileSync("app/hq/schools/[id]/website/actions.ts", "utf8");
    expect(act).toContain("resolveAssetByKey(p.data.tenantId, p.data.key)");
    expect(readFileSync("lib/modules/site-assets/legacy-upload.ts", "utf8")).toContain("(^|\\/)\\.\\.(\\/|$)|\\/\\/");
    expect(readFileSync("supabase/migrations/20261211000053_hq_site_content.sql", "utf8")).toContain("p_key ~ '(^|/)\\.\\.(/|$)'");
  });
});

describe("enquiry forms in Hindi", () => {
  it("translates the demo form and the real admissions form", () => {
    for (const f of ["components/site/DemoEnquiry.tsx", "components/site/blocks/EnquiryForm.tsx"]) {
      const s = readFileSync(f, "utf8");
      for (const t of ["अभिभावक का नाम", "मोबाइल नंबर", "बच्चे का नाम", "पूछताछ भेजें"]) expect(s, `${f}: ${t}`).toContain(t);
    }
    expect(readFileSync("components/site/blocks/EnquiryForm.tsx", "utf8")).toContain("<DemoEnquiry lang={env.lang} />");
  });
});
