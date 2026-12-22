/**
 * Pre-school website designs: 19 themed designs (balloons, space, under the sea, safari ...) and the 60-design kit.
 * Both were built outside the app as a design kit and converted by scripts/preschool/convert.py; each design is one
 * page with content slots (lib/site/preschool/templates/<id>.ts) plus its CSS (public/preschool/<id>.css).
 */
import INDEX from "./templates/index.json";

export type PreschoolSet = "themed" | "kit";

export interface PreschoolDesign {
  id: string;
  /** Number shown in galleries: 1 to 19 for the themed set, 20 to 79 for the kit. */
  n: number;
  name: string;
  set: PreschoolSet;
  /** Shared stylesheet in public/preschool/. */
  shared: "school" | "kit";
  /** The design's own hero text, shown on the demo so each design keeps its character. */
  sample: { headline?: string; lead?: string; kicker?: string; cta?: string; cta2?: string };
  sampleName: string;
}

type Raw = { id: string; name: string; set: string; shared: string; sample: Record<string, string>; sampleName: string };

export const PRESCHOOL_DESIGNS: readonly PreschoolDesign[] = (INDEX as Raw[]).map((d, i) => ({
  id: d.id, n: i + 1, name: d.name, set: d.set as PreschoolSet, shared: d.shared as "school" | "kit", sample: d.sample, sampleName: d.sampleName,
}));

const BY_ID = new Map(PRESCHOOL_DESIGNS.map((d) => [d.id, d]));
export const preschoolDesign = (id: unknown): PreschoolDesign | undefined => (typeof id === "string" ? BY_ID.get(id) : undefined);

/** Three designs every pre-school gets, on any plan: the rest are premium (lib/site/premium.ts). */
export const PRESCHOOL_SHOWCASE: readonly string[] = ["e-balloon-parade", "e-space-explorers", "k-01"];
export const DEFAULT_PRESCHOOL_DESIGN = "e-balloon-parade";

/** The design a school may show: its own choice when its plan includes it, otherwise the default. */
export function allowedPreschoolDesign(choice: unknown, premium: boolean): PreschoolDesign {
  const d = preschoolDesign(choice);
  if (d && (premium || PRESCHOOL_SHOWCASE.includes(d.id))) return d;
  return BY_ID.get(DEFAULT_PRESCHOOL_DESIGN) as PreschoolDesign;
}

export const PRESCHOOL_DESIGN_COUNT = PRESCHOOL_DESIGNS.length;
