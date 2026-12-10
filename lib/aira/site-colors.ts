/**
 * Reads a school's existing website and works out its brand colours: primary, secondary, accent, background, text,
 * button, whether it uses gradients, and whether it is dark or multicolour. Pure parsing lives here (testable);
 * the network fetch is in site-colors-fetch.ts and is SSRF-guarded.
 */
import { contrast, hueGap, hueSat, luminance, rgbToHex } from "@/lib/site/color";
import type { SiteColors } from "./theme";

const HEX = /#([0-9a-f]{3}|[0-9a-f]{6})\b/gi;
const RGB = /rgba?\(\s*(\d{1,3})[\s,]+(\d{1,3})[\s,]+(\d{1,3})(?:[\s,/]+([\d.]+%?))?\s*\)/gi;
const HSL = /hsla?\(\s*([\d.]+)(?:deg)?[\s,]+([\d.]+)%[\s,]+([\d.]+)%(?:[\s,/]+([\d.]+%?))?\s*\)/gi;

function normHex(h: string): string {
  const v = h.replace("#", "").toLowerCase();
  return `#${(v.length === 3 ? v.split("").map((c) => c + c).join("") : v).toUpperCase()}`;
}
function hslToHex(h: number, s: number, l: number): string {
  s /= 100; l /= 100;
  const k = (n: number) => (n + h / 30) % 12, a = s * Math.min(l, 1 - l);
  const f = (n: number) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  return rgbToHex([f(0) * 255, f(8) * 255, f(4) * 255]);
}
const opaque = (alpha?: string) => alpha === undefined || (alpha.endsWith("%") ? parseFloat(alpha) / 100 : parseFloat(alpha)) >= 0.6;

/** Every colour in a piece of CSS, with the property it was used for. */
export function colorsInCss(css: string): { color: string; prop: string; button: boolean; page: boolean }[] {
  const out: { color: string; prop: string; button: boolean; page: boolean }[] = [];
  const rules = css.replace(/\/\*[\s\S]*?\*\//g, "").split("}");
  for (const rule of rules) {
    const [selector = "", body = ""] = rule.split("{");
    const button = /\b(btn|button|cta|primary)\b/i.test(selector);
    // the page background is set on html, body, :root or main
    const page = /(^|[\s,])(html|body|:root|main)([\s,.:#[]|$)/i.test(selector.trim());
    for (const decl of body.split(";")) {
      const i = decl.indexOf(":");
      if (i < 0) continue;
      const prop = decl.slice(0, i).trim().toLowerCase();
      const value = decl.slice(i + 1);
      const isVar = prop.startsWith("--");
      if (!isVar && !/(^|-)(color|background|fill|stroke|border|shadow)/.test(prop)) continue;
      for (const m of value.matchAll(HEX)) out.push({ color: normHex(m[0]), prop, button, page });
      for (const m of value.matchAll(RGB)) if (opaque(m[4])) out.push({ color: rgbToHex([+m[1]!, +m[2]!, +m[3]!]), prop, button, page });
      for (const m of value.matchAll(HSL)) if (opaque(m[4])) out.push({ color: hslToHex(+m[1]!, +m[2]!, +m[3]!), prop, button, page });
    }
  }
  return out;
}

/** Inline <style> blocks, style attributes and the theme-color meta of a page. */
export function cssFromHtml(html: string): { css: string; themeColor?: string; stylesheets: string[] } {
  const styles = [...html.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/gi)].map((m) => m[1] ?? "");
  const attrs = [...html.matchAll(/\sstyle\s*=\s*"([^"]{0,600})"/gi)].map((m) => `x{${m[1]}}`);
  const theme = /<meta[^>]+name=["']theme-color["'][^>]*content=["']([^"']+)["']/i.exec(html)?.[1]
    ?? /<meta[^>]+content=["']([^"']+)["'][^>]*name=["']theme-color["']/i.exec(html)?.[1];
  const stylesheets = [...html.matchAll(/<link[^>]+rel=["']?stylesheet["']?[^>]*>/gi)]
    .map((m) => /href=["']([^"']+)["']/i.exec(m[0])?.[1]).filter((h): h is string => !!h).slice(0, 6);
  const themeColor = theme && /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(theme.trim()) ? normHex(theme.trim()) : undefined;
  return { css: [...styles, ...attrs].join("\n"), themeColor, stylesheets };
}

/**
 * Turns colour usage into a brand reading. Saturated colours are ranked by how often they appear (buttons and the
 * theme-color meta count extra); background and text are the most used very light / very dark neutrals.
 */
export function analyseSiteColors(input: { css: string; themeColor?: string }): SiteColors {
  const uses = colorsInCss(input.css);
  const weight = new Map<string, number>();
  const bump = (c: string, w: number) => weight.set(c, (weight.get(c) ?? 0) + w);
  const bgWeight = new Map<string, number>(), textWeight = new Map<string, number>();
  let buttonColor: string | undefined, buttonBest = 0;
  const buttons = new Map<string, number>();
  for (const u of uses) {
    const { s } = hueSat(u.color), L = luminance(u.color);
    if (s > 0.28 && L > 0.02 && L < 0.92) {
      bump(u.color, (u.button ? 3 : 1) * (u.prop.includes("background") ? 1.4 : 1));
      if (u.button && u.prop.includes("background")) buttons.set(u.color, (buttons.get(u.color) ?? 0) + 1);
    }
    if (u.prop.includes("background") && (L > 0.85 || L < 0.03)) bgWeight.set(u.color, (bgWeight.get(u.color) ?? 0) + (u.page ? 6 : 1));
    if (u.prop === "color" && s < 0.3 && L < 0.12) textWeight.set(u.color, (textWeight.get(u.color) ?? 0) + 1);
  }
  if (input.themeColor && hueSat(input.themeColor).s > 0.2) bump(input.themeColor, 8);
  for (const [c, n] of buttons) if (n > buttonBest) { buttonBest = n; buttonColor = c; }
  const ranked = [...weight.entries()].sort((a, b) => b[1] - a[1]).map(([c]) => c);
  // merge near-duplicates (same hue family) so primary, secondary and accent are genuinely different colours
  const distinct: string[] = [];
  for (const c of ranked) {
    if (distinct.every((d) => hueGap(hueSat(d).h, hueSat(c).h) > 24 || Math.abs(luminance(d) - luminance(c)) > 0.25)) distinct.push(c);
    if (distinct.length === 6) break;
  }
  const top = (m: Map<string, number>) => [...m.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
  const background = top(bgWeight);
  const text = top(textWeight) ?? (background && luminance(background) < 0.2 ? "#F5F5F5" : undefined);
  const primary = distinct[0];
  // the accent is the strongest remaining colour that sits apart from the primary on the colour wheel
  const accent = distinct.slice(1).find((c) => primary && hueGap(hueSat(c).h, hueSat(primary).h) > 40) ?? distinct[1];
  const secondary = distinct.find((c) => c !== primary && c !== accent);
  const hues = distinct.filter((c) => hueSat(c).s > 0.45).map((c) => hueSat(c).h);
  const spread = hues.filter((h, i) => hues.slice(0, i).every((x) => hueGap(x, h) > 50)).length;
  return {
    primary, secondary, accent, background, text, button: buttonColor,
    gradients: /(linear|radial|conic)-gradient\(/i.test(input.css),
    dark: background ? luminance(background) < 0.2 : undefined,
    multicolour: spread >= 4,
  };
}

/** True when a website's text and background (if both were found) read well together; a sanity check for the preview. */
export const readable = (c: SiteColors) => !c.text || !c.background || contrast(c.text, c.background) >= 4.5;
