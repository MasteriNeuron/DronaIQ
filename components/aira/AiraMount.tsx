import { headers } from "next/headers";
import { airaThemeCss, publicConfig, resolveTheme, schoolPack, type AiraPublicConfig } from "@/lib/aira/server";
import type { AiraTheme } from "@/lib/aira/theme";
import type { Viewer } from "@/lib/aira/engine";
import { AiraWidget } from "./AiraWidget";

/** Bump when public/aira/aira.css changes, so browsers fetch the new file. */
export const AIRA_CSS_VERSION = "3";

/** The stylesheet and this school's theme variables (nonce'd, because the CSP blocks inline style attributes). */
export async function AiraStyles({ themes }: { themes: AiraTheme[] }) {
  const nonce = (await headers()).get("x-nonce") ?? undefined;
  return (
    <>
      <link rel="stylesheet" href={`/aira/aira.css?v=${AIRA_CSS_VERSION}`} precedence="aira" />
      <style nonce={nonce} dangerouslySetInnerHTML={{ __html: themes.map((t) => airaThemeCss(t)).join("") }} />
    </>
  );
}

/**
 * Puts Aira on a page. Website pages pass the school's site palette so Aira matches it unless the school picked
 * a theme; portal pages pass scope "portal". Never throws: if anything fails, the page simply has no chatbot.
 */
export async function AiraMount(props: {
  tenantId: string; tenantSlug: string; schoolName: string; sitePaletteId?: string | null; siteDark?: boolean; scope?: "public" | "portal"; viewer?: Viewer;
  /** The look to use until the school saves its own Aira settings (pre-schools start on "playful"). */
  defaultStyle?: "premium" | "playful";
}) {
  let config: AiraPublicConfig, theme: AiraTheme;
  try {
    let entry = await schoolPack(props.tenantId, props.schoolName);
    if (props.defaultStyle && !entry.settings.updated_at) entry = { ...entry, settings: { ...entry.settings, visual_style: props.defaultStyle } };
    if (!entry.settings.enabled) return null;
    theme = resolveTheme(entry.settings, props.sitePaletteId, props.siteDark);
    config = publicConfig(entry, props.tenantSlug, theme, props.scope ?? "public", props.viewer ?? "public");
  } catch (e) {
    console.error("[aira] mount skipped", (e as Error).message);
    return null;
  }
  return (
    <>
      <AiraStyles themes={[theme]} />
      <AiraWidget config={config} />
    </>
  );
}
