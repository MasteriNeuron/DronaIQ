import { cleanSectionChoices } from "@/lib/site/sections/catalog";
import { z } from "zod";
import { THEME_IDS, type ProvisionInput } from "@/lib/provisioning/provision";
import { checkSlug } from "./slugs";
import { TRIAL_PLAN, pluginsFor } from "@/lib/plans/catalog";
import { LAYOUT_IDS, isPaletteId } from "@/lib/site/design";
import { preschoolDesign } from "@/lib/site/preschool/catalog";

export const BOARDS = ["CBSE", "ICSE", "STATE"] as const;
export const STRENGTH_BANDS = ["Under 300", "300-700", "700-1200", "1200-2000", "2000+"] as const;
export const TRIAL_DAYS = 14;

export const OnboardingSchema = z.object({
  schoolName: z.string().trim().min(3, "Enter the school's full name.").max(120),
  city: z.string().trim().min(2, "Enter the city.").max(60),
  state: z.string().trim().min(2, "Enter the state.").max(60),
  board: z.enum(BOARDS),
  strength: z.enum(STRENGTH_BANDS),
  slug: z.string().transform((s) => s.trim().toLowerCase()).refine((s) => checkSlug(s).ok, "Choose a valid web address (letters, numbers, hyphens)."),
  themeId: z.enum(THEME_IDS),
  /** Checked against India Post in the onboarding action (checkIndianAddress); optional here so older callers still parse. */
  pin: z.string().trim().regex(/^\d{6}$/, "Enter the 6-digit PIN code.").optional(),
  district: z.string().trim().min(2).max(60).optional(),
  /** The school website design: one of the 12 layouts and any of the palettes. Optional so older callers still parse. */
  layout: z.enum(LAYOUT_IDS as unknown as [string, ...string[]]).optional(),
  palette: z.string().refine(isPaletteId, "Pick a colour palette.").optional(),
  /** A pre-school or play school gets the pre-school designs (lib/site/preschool). */
  kind: z.enum(["school", "preschool"]).optional(),
  preschool: z.string().refine((id) => Boolean(preschoolDesign(id)), "Pick a pre-school design.").optional(),
  /** Nav bar, buttons and section designs (lib/site/sections/catalog.ts); invalid values are dropped, never an error. */
  sections: z.record(z.string(), z.unknown()).optional().transform((r) => cleanSectionChoices(r)),
});
export type OnboardingInput = z.infer<typeof OnboardingSchema>;

/** Everything a brand-new school starts with: the full flagship site and a 14-day trial of the Growth plan (ERP + intelligence). CBSE gets Appendix IX. */
export function onboardingToProvision(i: OnboardingInput, user: { id: string; fullName?: string; phone?: string }): ProvisionInput {
  const plugins = pluginsFor(TRIAL_PLAN, i.board) as ProvisionInput["plugins"];
  return {
    slug: i.slug, name: i.schoolName, board: i.board, city: i.city, state: i.state, studentBand: i.strength,
    themeId: i.themeId, status: "trial", planTier: "trial", trialDays: TRIAL_DAYS, plugins,
    contact: { address: [i.city, i.district && i.district !== i.city ? i.district : null, i.pin ? `${i.state} ${i.pin}` : i.state].filter(Boolean).join(", "), whatsapp: user.phone?.replace(/\D/g, "").slice(-10) || undefined, phone: user.phone },
    principalName: user.fullName,
    brandConfig: {
      onboarded: true,
      ...(i.kind === "preschool" ? { schoolKind: "preschool" } : {}),
      ...(i.layout && i.palette ? { design: { layout: i.layout, palette: i.palette, ...i.sections, ...(i.kind === "preschool" && i.preschool ? { preschool: i.preschool } : {}) } } : {}),
      location: { district: i.district ?? i.city, state: i.state, pin: i.pin ?? null },
    },
    actor: { userId: user.id, role: "principal" },
  };
}
