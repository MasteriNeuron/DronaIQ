import { notFound } from "next/navigation";
import { AiraStyles } from "@/components/aira/AiraMount";
import { AiraWidget } from "@/components/aira/AiraWidget";
import { DEFAULT_SETTINGS, publicConfig } from "@/lib/aira/server";
import { buildIndex } from "@/lib/aira/engine";
import { samplePack } from "@/lib/aira/sample";
import { DEFAULT_ASSISTANT_NAME } from "@/lib/aira/name-faces";
import { airaThemeById, validAiraThemes } from "@/lib/aira/theme";
import { buildPalette, ALL_PALETTE_SEEDS } from "@/lib/site/design";

/**
 * Development-only gallery for checking Aira against many website styles (used for the screenshots in review).
 * Returns 404 unless AIRA_PREVIEW=1 is set, so it never exists in production.
 */
type SP = Promise<Record<string, string | undefined>>;
export default async function AiraPreview({ searchParams }: { searchParams: SP }) {
  if (process.env.AIRA_PREVIEW !== "1") notFound();
  const sp = await searchParams;
  const theme = airaThemeById(sp.theme) ?? validAiraThemes()[0]!;
  const seed = ALL_PALETTE_SEEDS.find((s) => s[0] === theme.paletteId)!;
  const base = buildPalette(seed);
  // the 147 site palettes are all light; a dark website is simulated for the "deep" themes
  const site = theme.dark ? { ...base, bg: "#0B1020", fg: "#E8ECF6", surface: "#141B33", line: "#26304F", tint: "#151D3A", primary: "#0F1630", onPrimary: "#E8ECF6", dark: true } : base;
  const pack = samplePack();
  const settings = { tenant_id: pack.tenantId, ...DEFAULT_SETTINGS, contact_phone: pack.contact.phone!, contact_email: pack.contact.email!, contact_whatsapp: pack.contact.whatsapp!, contact_address: pack.contact.address!, map_url: pack.contact.mapUrl!, operating_hours: pack.contact.hours!,
    quick_actions: ["admissions", "programmes", "events", "facilities", "location", "contact"], visual_style: (sp.style === "playful" ? "playful" : "premium") as "premium" | "playful", avatar_key: sp.avatar ?? DEFAULT_SETTINGS.avatar_key,
    assistant_name: sp.name ?? DEFAULT_ASSISTANT_NAME, position: (sp.pos === "left" ? "left" : "right") as "left" | "right" };
  // eslint-disable-next-line react-hooks/purity -- development-only preview with sample dates
  const config = { ...publicConfig({ pack, index: buildIndex(pack), settings, at: Date.now(), restricted: new Map() }, "demo-preview", theme, "public"), scope: "demo" as const, demoPack: pack };
  const ask = sp.ask ? sp.ask.split("|") : undefined;
  return (
    <div className={`aira-preview-site${site.dark ? " dark" : ""}`}>
      <AiraStyles themes={[theme]} />
      <style>{`
        body{margin:0}
        .aira-preview-site{min-height:100dvh;background:${site.bg};color:${site.fg};font-family:system-ui,sans-serif}
        .aira-preview-site header{display:flex;align-items:center;gap:24px;padding:18px 40px;background:${site.primary};color:${site.onPrimary}}
        .aira-preview-site header b{font-size:20px}.aira-preview-site nav{display:flex;gap:22px;opacity:.9;font-size:14px}
        .aira-preview-site .hero{padding:80px 40px;display:grid;grid-template-columns:1.1fr 1fr;gap:40px;background:linear-gradient(135deg,${site.tint},${site.bg})}
        .aira-preview-site h1{font-size:46px;line-height:1.05;margin:0 0 14px;color:${site.dark ? "#fff" : site.primary}}
        .aira-preview-site .cta{display:inline-block;margin-top:18px;padding:12px 22px;border-radius:999px;background:${site.cta};color:${site.onCta};font-weight:700}
        .aira-preview-site .ph{border-radius:24px;min-height:320px;background:linear-gradient(160deg,${site.accent},${site.secondary});opacity:.85}
        .aira-preview-site .cards{display:grid;grid-template-columns:repeat(3,1fr);gap:20px;padding:30px 40px}
        .aira-preview-site .cards div{background:${site.surface};border:1px solid ${site.line};border-radius:18px;height:150px}
        @media(max-width:700px){.aira-preview-site .hero{grid-template-columns:1fr;padding:40px 20px}.aira-preview-site nav{display:none}.aira-preview-site .cards{grid-template-columns:1fr}}
      `}</style>
      <header><b>Drona Public School</b><nav><span>About</span><span>Admissions</span><span>Academics</span><span>Gallery</span><span>Contact</span></nav></header>
      <section className="hero"><div><h1>Where young minds grow with joy</h1><p>{site.name} palette · Aira theme {theme.id}</p><span className="cta">Apply for 2027–28</span></div><div className="ph" /></section>
      <section className="cards"><div /><div /><div /></section>
      <AiraWidget config={config} initialOpen={sp.open === "1"} initialScreen={(sp.screen as "welcome" | "chat" | "explore") ?? "welcome"} autoAsk={ask} />
    </div>
  );
}
