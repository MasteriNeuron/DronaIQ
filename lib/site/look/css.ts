import type { Palette } from "@/lib/site/design";
import { LOOK_ANIMS, LOOK_BGS, LOOK_EASING, LOOK_STYLES } from "./data";
import { LOOK_HEAD_FONTS, LOOK_TEXT_FONTS, fontFace } from "./fonts";
import type { LookChoice } from "./parse";

/** What the page root and the background layer carry for a school's Look choice (all data attributes: no inline style). */
export interface LookRender {
  root: Record<string, string>;
  bg: Record<string, string>;
  css: string;
  /** Whether the reveal/tilt script is needed. */
  motion: boolean;
}

const SENTINEL = ["pri", "acc", "pop", "ink", "bg", "surf"] as const;
const rgb = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)).join(",");

/** Writes the palette into a background recipe (the recipe carries placeholder colours 0a0b01..0a0b06). */
function paint(s: string, c: Record<(typeof SENTINEL)[number], string>): string {
  return s
    .replace(/rgba\(10,11,([1-6]),/g, (_m, n: string) => `rgba(${rgb(c[SENTINEL[Number(n) - 1] as keyof typeof c])},`)
    .replace(/(%23|#)0a0b0([1-6])/g, (_m, pre: string, n: string) => `${pre}${c[SENTINEL[Number(n) - 1] as keyof typeof c].slice(1)}`);
}

/**
 * The Look layer for one request. Every value comes from the tables in this folder or the school's palette (never from a
 * visitor or school text), so nothing here can be injected. The fixed rules live in public/site-look/look.css.
 */
export function renderLook(look: LookChoice | undefined, p: Palette): LookRender | null {
  if (!look) return null;
  const root: Record<string, string> = {}, bg: Record<string, string> = {};
  let css = "";
  const vars: string[] = [];
  const style = look.style ? LOOK_STYLES[look.style - 1] : undefined;
  if (style) {
    if (style.o) root["data-lk-s"] = String(style.o);
    else if (style.v) {
      root["data-lk-s"] = "99";
      css += `.site-root[data-lk-s="99"]{${Object.entries(style.v).map(([k, v]) => `--${k}:${v}`).join(";")}}`;
      if (style.x) root["data-lk-x"] = "1";
    }
    vars.push(`--hl:${p.dark ? "rgba(255,255,255,.07)" : "#fff"}`, `--sd:${p.dark ? "rgba(0,0,0,.55)" : "rgba(40,50,90,.22)"}`);
  }
  const b = look.bg ? LOOK_BGS[look.bg - 1] : undefined;
  if (b) {
    if (b.o !== undefined) bg["data-b"] = String(b.o);
    else if (b.i) {
      const c = { pri: p.primary, acc: p.accent, pop: p.secondary, ink: p.fg, bg: p.bg, surf: p.surface };
      bg["data-b"] = "99";
      css += `.lk-bgl[data-b="99"]{background-image:${paint(b.i, c)};background-size:${b.s ?? "auto"};background-position:${b.p ?? "0 0"}${b.bc ? `;background-color:${paint(b.bc, c)}` : ""};--lk-bw:${b.w ?? 60}px;--lk-bh:${b.h ?? 60}px}`;
    }
    // The generated recipes use the Look Lab's names for the palette colours.
    vars.push(`--pb:${p.dark ? p.primary : p.secondary}`);
  }
  const a = look.anim ? LOOK_ANIMS[look.anim - 1] : undefined;
  let motion = false;
  if (a) {
    if (a.a !== undefined) { root["data-lk-a"] = String(a.a); if ([1, 4, 6, 8].includes(a.a)) motion = true; }
    if (a.rv) { root["data-lk-rv"] = String(a.rv); motion = true; }
    if (a.lp) root["data-lk-lp"] = String(a.lp);
    if (a.bm) root["data-lk-bm"] = a.bm;
    if (a.tx) root["data-lk-tx"] = String(a.tx);
    vars.push(`--lk-ez:${LOOK_EASING[a.ez ?? 0] ?? LOOK_EASING[0]}`, `--lk-ls:${a.ls ?? 6}s`, `--lk-bt:${a.bt ?? 30}s`);
  }
  const hf = look.head ? LOOK_HEAD_FONTS[look.head - 1] : undefined, tf = look.text ? LOOK_TEXT_FONTS[look.text - 1] : undefined;
  if (hf) { css += fontFace(hf); vars.push(`--site-display:${hf.stack}`, `--site-numerals:${hf.stack}`); }
  if (tf) { if (tf.file?.s !== hf?.file?.s) css += fontFace(tf); vars.push(`--site-body:${tf.stack}`); }
  if (vars.length) css += `.site-root{${vars.join(";")}}`;
  if (!Object.keys(root).length && !Object.keys(bg).length && !css) return null;
  return { root, bg, css, motion: motion || root["data-lk-s"] === "16" };
}
