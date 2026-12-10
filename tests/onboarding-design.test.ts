import { describe, expect, it } from "vitest";
import { OnboardingSchema, onboardingToProvision } from "@/lib/onboarding/input";

const base = { schoolName: "Sant Xavier School", city: "Lucknow", state: "Uttar Pradesh", board: "CBSE", strength: "300-700", slug: "sant-xavier", themeId: "royal-oxford", pin: "226001", district: "Lucknow" };

describe("sign-up saves the chosen website design and the district", () => {
  it("accepts any layout with any palette, and rejects unknown ones", () => {
    expect(OnboardingSchema.safeParse({ ...base, layout: "gurukul", palette: "sapphire-gold" }).success).toBe(true);
    expect(OnboardingSchema.safeParse({ ...base, layout: "nope", palette: "kesar" }).success).toBe(false);
    expect(OnboardingSchema.safeParse({ ...base, layout: "gurukul", palette: "nope" }).success).toBe(false);
  });
  it("stores the design and location in the school's settings", () => {
    const i = OnboardingSchema.parse({ ...base, layout: "gurukul", palette: "saffron-ivory" });
    const p = onboardingToProvision(i, { id: "u" });
    expect(p.brandConfig).toMatchObject({ onboarded: true, design: { layout: "gurukul", palette: "saffron-ivory" }, location: { district: "Lucknow", state: "Uttar Pradesh", pin: "226001" } });
  });
  it("still works for older callers that send no design", () => {
    const p = onboardingToProvision(OnboardingSchema.parse(base), { id: "u" });
    expect(p.brandConfig).not.toHaveProperty("design");
  });
});
