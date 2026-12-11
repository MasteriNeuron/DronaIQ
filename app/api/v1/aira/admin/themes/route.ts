import { tenantRoute } from "@/lib/api/v1";
import { json } from "@/lib/api/errors";
import { createAdminClient } from "@/lib/supabase/admin";
import { airaThemeCss, validAiraThemes } from "@/lib/aira/theme";

/** Every validated theme with its swatch and CSS, for the admin theme picker (applied with a constructable stylesheet). */
let cached: { items: unknown[]; css: string } | null = null;
export const GET = tenantRoute("chatbot:admin", "aira_assistant", async () => {
  if (!cached) {
    const themes = validAiraThemes();
    cached = {
      items: themes.map((t) => ({ id: t.id, paletteId: t.paletteId, name: t.paletteName, variant: t.variant, dark: t.dark, swatch: [t.tokens.bg, t.tokens.blob1, t.tokens.blob2, t.tokens.accent, t.tokens.brandInk] })),
      css: themes.map((t) => airaThemeCss(t)).join(""),
    };
  }
  void createAdminClient;
  return json(cached, 200, { "cache-control": "private, max-age=3600" });
});
