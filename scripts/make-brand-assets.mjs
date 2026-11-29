// Generates the placeholder DronaIQ badge + WebP/AVIF variants + app icon.
// Replace public/brand/dronaiq-badge.png with the real badge, then re-run: node scripts/make-brand-assets.mjs --from-existing
import sharp from "sharp";
import { existsSync, writeFileSync } from "node:fs";

const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#E8BA4A"/><stop offset="1" stop-color="#D49B27"/></linearGradient></defs>
<circle cx="256" cy="256" r="250" fill="#061328"/><circle cx="256" cy="256" r="236" fill="none" stroke="url(#g)" stroke-width="10"/>
<circle cx="256" cy="256" r="196" fill="#0A2142"/>
<path d="M176 140h86c72 0 118 48 118 116s-46 116-118 116h-86z M222 182v148h38c44 0 72-30 72-74s-28-74-72-74z" fill="url(#g)" fill-rule="evenodd"/>
<g stroke="#0F62FE" stroke-width="5" fill="#0F62FE"><path d="M300 200l36 30-30 40 40 34" fill="none"/><circle cx="300" cy="200" r="9"/><circle cx="336" cy="230" r="9"/><circle cx="306" cy="270" r="9"/><circle cx="346" cy="304" r="9"/></g>
</svg>`;
const fromExisting = process.argv.includes("--from-existing") && existsSync("public/brand/dronaiq-badge.png");
const src = fromExisting ? sharp("public/brand/dronaiq-badge.png") : sharp(Buffer.from(svg), { density: 300 });
const base = await src.resize(1024, 1024, { fit: "cover" }).png().toBuffer();
if (!fromExisting) writeFileSync("public/brand/dronaiq-badge.png", base);
await sharp(base).resize(512, 512).webp({ quality: 82 }).toFile("public/brand/dronaiq-badge.webp");
await sharp(base).resize(512, 512).avif({ quality: 55 }).toFile("public/brand/dronaiq-badge.avif");
// Emblem crop (Drona + neural D, no outer ring text) for icon/navbar.
// Emblem = the Drona + neural "D" with arrow (top ~60% of the badge), centred on a square canvas.
const crop = fromExisting
  ? { left: 168, top: 112, width: 800, height: 476 } // real badge, in 1024px space
  : { left: 128, top: 128, width: 768, height: 768 };
// Paint the outer gold ring white so the crop corners stay clean.
const ringMask = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024"><circle cx="512" cy="512" r="540" fill="none" stroke="#fff" stroke-width="120"/></svg>');
const clean = fromExisting ? await sharp(base).composite([{ input: ringMask }]).png().toBuffer() : base;
const emblem = () => sharp(clean).extract(crop).resize({ width: 220, height: 220, fit: "contain", background: { r: 255, g: 255, b: 255, alpha: 0 } });
await emblem().png().toFile("app/icon.png");
await sharp(clean).extract(crop).resize({ width: 96, height: 96, fit: "contain", background: { r: 255, g: 255, b: 255, alpha: 0 } }).webp({ quality: 88 }).toFile("public/brand/dronaiq-emblem.webp");
console.log("brand assets written");
