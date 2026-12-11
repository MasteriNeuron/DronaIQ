#!/usr/bin/env node
/* eslint-disable @typescript-eslint/no-require-imports */
/**
 * Builds the "Look" layer from the owner's Look Lab v2 file (design/owner/look-lab.html):
 *   lib/site/look/names.ts    names and counts only (safe for the browser: pickers use it)
 *   lib/site/look/data.ts     style variables, background recipes and animation recipes (server only)
 *   lib/site/look/labSeeds.ts the Look Lab colour palettes as palette seeds
 *   public/site-look/look.css the static rules (card styles, motion, text effects, backgrounds)
 * Only the Look Lab's backgrounds, animations, colours, card styles and type pairings are used, and they are kept apart from the
 * section designs. Run: node scripts/site/look-data.cjs   (output is reproducible; commit the result).
 */
const fs = require("fs"), vm = require("vm"), path = require("path");
const root = path.resolve(__dirname, "../..");
const html = fs.readFileSync(path.join(root, "design/owner/look-lab.html"), "utf8");
const scriptSrc = html.match(/<script[^>]*>([\s\S]*?)<\/script>/)[1];
const cut = scriptSrc.indexOf("/* ===== apply ===== */");
const pre = scriptSrc.slice(0, cut);

const el = () => ({ add() {}, value: 0, textContent: "", dataset: {}, style: { setProperty() {} } });
const ctx = { document: { getElementById: el, body: el(), documentElement: el(), createElement: el, head: el() }, console, Math, location: { hash: "" }, Option: function () {}, addEventListener() {} };
vm.createContext(ctx);
vm.runInContext(pre + `;globalThis.__o={PL:PL,STY:STY,GEN:GEN,NS0:NS0,BGN:BGN,NB0:NB0,BGL:BGL,ANL:ANL,ALP:ALP,ALS:ALS,ALB:ALB,ALA:ALA,EZ:EZ,SVK:SVK,derive:derive,FHL:FHL,FBL:FBL,NLOOK:NLOOK};`, ctx);
const o = ctx.__o;

// ---------------------------------------------------------------- palettes
const LEAK = /gateiq|pariksha|ugc|dronaiq|aptixpress|gyanastra|takku/i;
const seedHex = (h) => "#" + h.toUpperCase();
const labSeeds = [];
o.PL.forEach((p, i) => {
  if (LEAK.test(p[0])) return;
  // [id, name, primary, accent, secondary, bg]: the Look Lab's primary, accent and "soft" colour, on its page colour.
  labSeeds.push([`lab-${i}`, p[0], seedHex(p[4]), seedHex(p[5]), seedHex(p[6]), seedHex(p[1])]);
});

// ---------------------------------------------------------------- card styles (originals 1..24 live in look.css, generated ones in data)
const styles = []; // {n: name, id: original index (0..23) or null, v: vars or null, x: gloss}
o.ALS.forEach((i) => {
  const s = o.STY[i];
  if (i < o.NS0) { if (s[1]) return; styles.push({ n: s[0], o: i + 1 }); }
  else { const g = o.GEN[i - o.NS0][1]; const v = {}; for (const k of o.SVK) v[k] = g[k]; styles.push({ n: s[0], v, x: g.x ? 1 : 0 }); }
});

// ---------------------------------------------------------------- backgrounds
const SENT = { pri: "0a0b01", acc: "0a0b02", pop: "0a0b03", ink: "0a0b04", bg: "0a0b05", surf: "0a0b06" };
const bgs = []; // {n, o: original index (static css)} or {n, i, s, p, bc, w, h}
o.ALB.forEach((i) => {
  const name = o.BGN[i];
  if (i < o.NB0) { bgs.push({ n: name, o: i }); return; }
  const r = o.BGL[i - o.NB0][1](SENT);
  const e = { n: name, i: r.i, s: r.s || "auto", w: r.w || 60, h: r.h || 60 };
  if (r.p) e.p = r.p;
  if (r.bc) e.bc = r.bc;
  for (const k of ["i", "s", "p", "bc"]) if (e[k] && /NaN|undefined/.test(e[k])) throw new Error(`bad background ${name}: ${k}`);
  bgs.push(e);
});

// ---------------------------------------------------------------- animations
const anims = o.ALA.map((i) => o.ANL[i]).map((a) => {
  const e = { n: a.n || ["Off", "Fade-up reveal", "Float", "Shimmer sweep", "3D tilt on hover", "Glow pulse", "Spotlight follow", "Parallax blobs", "Combo: reveal + shimmer"][a.a] };
  for (const k of ["a", "rv", "ez", "lp", "ls", "bm", "bt", "tx"]) if (a[k] !== undefined) e[k] = a[k];
  return e;
});
// The kicker and nav text effects need Look Lab's own markup (.kick, .nav): the school site has neither, so those three are left out.
const animsKept = anims.filter((a) => a.a !== 7); // 7 = parallax blobs: it moves the blob layer, which the light-only file hides, so it shows nothing
const animNames = animsKept.map((a) => a.n);

// ---------------------------------------------------------------- 1000 looks (the file's own derive())
const fontFiles = JSON.parse(/LOOK_FONT_FILES: readonly LookFont\[\] = (\[.*?\]);/s.exec(fs.readFileSync(path.join(root, "lib/site/look/fontList.ts"), "utf8"))[1]);
const headNames = fontFiles.filter((f) => f.h).map((f) => f.n), textNames = fontFiles.filter((f) => f.b).map((f) => f.n);
const looks = [];
for (let n = 0; n < o.NLOOK; n++) {
  const d = o.derive(n);
  const a = animsKept.indexOf(anims[o.ALA.indexOf(d.a)]) + 1; // 0 = no motion (parallax blobs shows nothing here)
  const h = headNames.indexOf(o.FHL[d.hf][0]) + 1, t = textNames.indexOf(o.FBL[d.bf][0]) + 1;
  if (o.ALS.indexOf(d.s) < 0 || o.ALB.indexOf(d.b) < 0 || !h || !t) throw new Error(`look ${n + 1} does not map`);
  looks.push([o.ALS.indexOf(d.s) + 1, o.ALB.indexOf(d.b) + 1, a, h, t, d.p]);
}

// ---------------------------------------------------------------- CSS
let css = html.match(/<style[^>]*>([\s\S]*?)<\/style>/)[1].replace(/\/\*[\s\S]*?\*\//g, "");
// Split into top-level rules (keyframes keep their inner braces).
function rules(text) {
  const out = []; let depth = 0, start = 0;
  for (let i = 0; i < text.length; i++) {
    if (text[i] === "{") depth++;
    else if (text[i] === "}") { depth--; if (depth === 0) { out.push(text.slice(start, i + 1).trim()); start = i + 1; } }
  }
  return out;
}
const CARD = ":is(.surface-paper,.surface-glass,.surface-spotlight):not(header,header *,[class^=\"dq-\"] *)";
const R = ".site-root";
const attrMap = { s: "lk-s", a: "lk-a", rv: "lk-rv", lp: "lk-lp", bm: "lk-bm", tx: "lk-tx", x: "lk-x", b: "b" };
function convSel(sel) {
  let s = sel.trim();
  s = s.replace(/\[data-(s|a|rv|lp|bm|tx|x)(="[^"]*")?\]/g, (m, k, v) => `${R}[data-${attrMap[k]}${v || ""}]`);
  // Only the first attribute becomes the root; a second one on the same compound (rare) is kept on the root as well.
  s = s.replace(/#bgl/g, ".lk-bgl").replace(/\.c(?![a-z-])/g, CARD).replace(/\.rv(?![a-z-])/g, ".lk-rv").replace(/\.in(?![a-z-])/g, ".lk-in");
  s = s.replace(/\.nav span\.l span/g, 'header nav[aria-label="Main"] a').replace(/\.kick(?![a-z-])/g, ".site-kicker");
  return s;
}
const keep = [];
for (const r of rules(css)) {
  if (r.startsWith("@keyframes")) { const nm = /@keyframes\s+(\w+)/.exec(r)[1]; if (["dr", "gs", "fl", "sh", "gp", "L1", "L2", "L3", "L4", "L5", "L6", "L7", "L8", "L10", "L11", "L14", "L15", "L16", "bpx", "bpy", "bpd", "bpr", "bzm", "bhu", "bro", "bdr", "hs", "tg", "ls", "ul", "kw", "kp"].includes(nm)) keep.push(r.replace(/@keyframes\s+(\w+)/, (m, n) => `@keyframes lk${n}`)); continue; }
  const sel = r.slice(0, r.indexOf("{"));
  if (/\.btn\b/.test(sel)) continue; // buttons keep the school's own button design
  const txKeep = /data-tx="[478]"/.test(sel);
  if (!txKeep && /\.kick|\.nav|\.never|#bgl i|\.pr\b|\.art\b|\.fld\b|\.av\b|\.nt\b/.test(sel) && !/data-s="(4|6|13|18)"/.test(sel)) continue;
  if (/data-s="(4|6|13|18)"/.test(sel) && /\.(fld|pill|av|nt|pr|art|nav|btn)/.test(sel)) continue; // Look Lab's own demo parts
  if (/^\[data-b="(1|2|3|4|7|8|9)"\]/.test(sel) && !/ i/.test(sel)) { keep.push(r.replace(/^\[data-b="(\d+)"\]/, '.lk-bgl[data-b="$1"]')); continue; }
  if (/^\[data-(s|a|rv|lp|bm|tx|x)\b/.test(sel)) keep.push(r);
}
let out = keep.map((r) => {
  if (r.startsWith("@keyframes")) return r.replace(/animation[^;{}]*;?/g, (m) => m).replace(/\banimation(-name)?:\s*(\w+)/g, "animation$1:lk$2");
  const i = r.indexOf("{");
  const sel = r.slice(0, i).split(/,(?![^(]*\))/).map(convSel).join(",");
  let body = r.slice(i);
  // keyframe names inside declarations
  body = body.replace(/animation(-name)?:\s*(dr|gs|fl|sh|gp|L\d+|bpx|bpy|bpd|bpr|bzm|bhu|bro|bdr|hs|tg|ls|ul|kw|kp)\b/g, (m, n, nm) => `animation${n || ""}:lk${nm}`);
  body = body.replace(/animation:\s*(sh)\b/g, "animation:lk$1").replace(/var\(--kick\)/g, "var(--lk-kick)");
  return sel + body;
}).join("\n");
// keyframe bodies that reference the card shadow variable stay as they are; rename the keyframes' own references
out = out.replace(/animation:([^;}]*)\b(sh|gp|fl|dr|gs)\b/g, (m, pre2, nm) => (/lk$/.test(pre2) ? m : `animation:${pre2}lk${nm}`));

const base = `/* Generated by scripts/site/look-data.cjs from design/owner/look-lab.html. Do not edit by hand. */
.lk-bgl{position:fixed;inset:0;z-index:-1;pointer-events:none;overflow:hidden}
.site-root{--lk-kick:var(--accent-ink);--ink:var(--fg);--surf:var(--surface);--pri:var(--primary);--acc:var(--accent);--pop:var(--pop1);--onpri:var(--on-primary);--onacc:var(--on-accent);--kick:var(--accent-ink);--csh:none}\n.site-root[data-lk-s]{--cbg:var(--surface);--cbd:1px solid var(--line);--csh:0 18px 40px -26px color-mix(in srgb,var(--primary) 60%,transparent);--cr:20px;--cbl:0px}
.site-root[data-lk-s] ${CARD}{position:relative;background:var(--cbg);border:var(--cbd);box-shadow:var(--csh);border-radius:var(--cr);-webkit-backdrop-filter:blur(var(--cbl));backdrop-filter:blur(var(--cbl));transition:transform .35s,box-shadow .35s}
.site-root[data-lk-s] ${CARD}:hover{transform:translateY(-3px)}
.site-root[data-lk-s] ${CARD}:before{content:none}
.site-root ${CARD}:after{content:"";position:absolute;inset:0;border-radius:inherit;pointer-events:none;opacity:0}
.site-root:is([data-lk-tx="4"],[data-lk-tx="8"]) .site-kicker:before{content:"";display:inline-block;vertical-align:middle;width:28px;height:3px;border-radius:3px;margin-right:10px;background:linear-gradient(90deg,var(--primary),var(--accent))}
.site-root :is(.lk-rv){will-change:opacity,transform}
@media (prefers-reduced-motion:reduce){.site-root[data-lk-a] *,.site-root[data-lk-a] *:before,.site-root[data-lk-a] *:after,.lk-bgl{animation:none!important;transition:none!important}.site-root .lk-rv:not(.lk-in){opacity:1!important;transform:none!important;filter:none!important;clip-path:none!important}}
`;
fs.writeFileSync(path.join(root, "public/site-look/look.css"), base + out.replace(/--ez/g, "--lk-ez").replace(/--ls\b/g, "--lk-ls").replace(/--bt\b/g, "--lk-bt").replace(/--bw\b/g, "--lk-bw").replace(/--bh\b/g, "--lk-bh").replace(/--rx\b/g, "--lk-rx").replace(/--ry\b/g, "--lk-ry").replace(/--mx\b/g, "--lk-mx").replace(/--my\b/g, "--lk-my").replace(/--px\b/g, "--lk-px").replace(/--py\b/g, "--lk-py") + "\n");

// ---------------------------------------------------------------- TypeScript output
const J = (v) => JSON.stringify(v);
fs.writeFileSync(path.join(root, "lib/site/look/names.ts"),
`// Generated by scripts/site/look-data.cjs from the owner's Look Lab v2 file. Do not edit by hand.
/** Names for the pickers (the recipes are in data.ts, which only the server loads). */
export const LOOK_STYLE_NAMES: readonly string[] = ${J(styles.map((s) => s.n))};
export const LOOK_BG_NAMES: readonly string[] = ${J(bgs.map((b) => b.n))};
export const LOOK_ANIM_NAMES: readonly string[] = ${J(animNames)};
/** The file's 1,000 looks: [card style, background, motion (0 none), heading font, text font, Look Lab colour number] (1-based positions). */
export const LOOK_PRESETS: readonly (readonly [number, number, number, number, number, number])[] = ${J(looks)};
/** Look Lab colour numbers in the file's own order, for a look whose colour fails the site's contrast check. */
export const LOOK_COLOUR_ORDER: readonly number[] = ${J(o.ALP)};
`);
fs.writeFileSync(path.join(root, "lib/site/look/data.ts"),
`// Generated by scripts/site/look-data.cjs from the owner's Look Lab v2 file. Do not edit by hand. Server only.
/** Card styles: o = one of the 24 original styles (rules in public/site-look/look.css), v = variables of a generated one. */
export interface LookStyle { n: string; o?: number; v?: Record<string, string>; x?: 1 | 0 }
export const LOOK_STYLES: readonly LookStyle[] = ${J(styles)};
/** Backgrounds: o = an original (rules in look.css); otherwise i/s/p/bc are the image, size, position and colour with the palette written as placeholder colours. */
export interface LookBg { n: string; o?: number; i?: string; s?: string; p?: string; bc?: string; w?: number; h?: number }
export const LOOK_BGS: readonly LookBg[] = ${J(bgs)};
/** Animations: a = original number, rv = reveal, ez = easing, lp = card loop, ls = loop seconds, bm = backdrop motion, bt = backdrop seconds, tx = text effect. */
export interface LookAnim { n: string; a?: number; rv?: number; ez?: number; lp?: number; ls?: number; bm?: string; bt?: number; tx?: number }
export const LOOK_ANIMS: readonly LookAnim[] = ${J(animsKept)};
export const LOOK_EASING: readonly string[] = ${J(o.EZ)};
`);
fs.writeFileSync(path.join(root, "lib/site/look/labSeeds.ts"),
`// Generated by scripts/site/look-data.cjs from the owner's Look Lab v2 file. Do not edit by hand.
import type { PaletteSeed } from "../design";
/** The Look Lab colours as palette seeds [id, name, primary, accent, secondary, page colour]. design.ts keeps only those that pass its contrast checks. */
export const LAB_SEEDS: readonly PaletteSeed[] = ${J(labSeeds)} as unknown as readonly PaletteSeed[];
`);
console.log({ styles: styles.length, bgs: bgs.length, anims: animsKept.length, palettes: labSeeds.length, css: (base + out).length });
