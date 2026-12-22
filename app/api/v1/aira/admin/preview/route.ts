import { tenantRoute } from "@/lib/api/v1";
import { json } from "@/lib/api/errors";
import { createAdminClient } from "@/lib/supabase/admin";
import { tenantById } from "@/lib/tenant/memo";
import { publicConfig, resolveTheme, schoolPack } from "@/lib/aira/server";
import { alternativeThemes } from "@/lib/aira/theme";

/** The school's Aira as a website visitor would see it, answered in the browser from the school's public facts. */
export const GET = tenantRoute("chatbot:admin", "aira_assistant", async ({ ctx }) => {
  const db = createAdminClient();
  const tenant = await tenantById(ctx.tenantId);
  const entry = await schoolPack(ctx.tenantId, tenant?.name ?? "School", db);
  const sitePalette = (tenant?.brandConfig as { design?: { palette?: string } } | undefined)?.design?.palette ?? null;
  const theme = resolveTheme(entry.settings, sitePalette);
  const pub = { ...entry.pack, facts: entry.pack.facts.filter((f) => f.audience === "public"), notices: entry.pack.notices.filter((n) => n.audience_roles.includes("all")), passages: entry.pack.passages.filter((p) => p.audience === "public") };
  const config = { ...publicConfig(entry, tenant?.slug ?? "preview", theme, "public"), scope: "demo" as const, demoPack: pub };
  return json({ config, sitePalette, siteTheme: resolveTheme({ ...entry.settings, theme_id: null }, sitePalette).id, alternatives: alternativeThemes(theme, 6).map((t) => t.id) });
});
