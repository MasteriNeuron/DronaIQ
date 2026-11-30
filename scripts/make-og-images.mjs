// Generates static 1200x630 OpenGraph social cards in public/brand/.
// Static assets keep runtime memory low on shared hosting and avoid cross-tenant leakage.
import sharp from "sharp";
import { readFileSync } from "node:fs";

const CARD_DEFS = [
  {
    file: "public/brand/dronaiq-og.png",
    eyebrow: "AI-NATIVE SCHOOL OPERATING SYSTEM",
    title1: "One workspace for Indian",
    title2: "K-12 schools.",
    subtitle1: "Four role portals, CBSE disclosure websites, ClearPay fees,",
    subtitle2: "academics, HR payroll, and grounded school AI.",
    domain: "dronaiq.in",
    pills: ["4 Role Portals", "Aurora Websites", "ClearPay Fees", "Bilingual EN / HI"],
  },
  {
    file: "public/brand/dronaiq-og-platform.png",
    eyebrow: "DRONAIQ PLATFORM ARCHITECTURE",
    title1: "Portals, Academics, Finance",
    title2: "& Campus Intelligence.",
    subtitle1: "Admissions, timetable, A4 report cards, double-entry accounting,",
    subtitle2: "payroll, and 7-area campus health scans on one core.",
    domain: "dronaiq.in/platform",
    pills: ["Admissions & SIS", "ClearPay & Tally", "7-Area Ops Scans", "School AI"],
  },
  {
    file: "public/brand/dronaiq-og-governance.png",
    eyebrow: "CBSE APPENDIX IX & DPDP GOVERNANCE",
    title1: "Child-safe school privacy",
    title2: "& disclosure readiness.",
    subtitle1: "Strict per-school isolation, guardian consent checks, certificate",
    subtitle2: "expiry alerts, and a 2-minute school self-assessment.",
    domain: "dronaiq.in/dpdp-readiness-check",
    pills: ["School Isolation", "Photo Consent", "60/30/7-Day Alerts", "EN / HI Check"],
  },
];

function esc(text) {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function buildSvg(card) {
  const pillsMarkup = card.pills
    .map((label, i) => {
      const x = 84 + i * 214;
      return `
        <g transform="translate(${x}, 465)">
          <rect width="198" height="44" rx="22" fill="#13294B" stroke="#E8BA4A" stroke-opacity="0.42" stroke-width="1.5" />
          <text x="99" y="28" text-anchor="middle" font-family="Segoe UI, Arial, sans-serif" font-size="16" font-weight="600" fill="#F9F4EA">${esc(label)}</text>
        </g>`;
    })
    .join("");

  return `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630">
    <defs>
      <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="#07152D"/>
        <stop offset="55%" stop-color="#0D2347"/>
        <stop offset="100%" stop-color="#142F5C"/>
      </linearGradient>
      <radialGradient id="glow" cx="0.82" cy="0.32" r="0.5">
        <stop offset="0%" stop-color="#F58220" stop-opacity="0.22"/>
        <stop offset="100%" stop-color="#F58220" stop-opacity="0"/>
      </radialGradient>
    </defs>
    <rect width="1200" height="630" fill="url(#bg)"/>
    <rect width="1200" height="630" fill="url(#glow)"/>
    <rect x="0" y="0" width="1200" height="6" fill="#FF9933"/>
    <rect x="0" y="6" width="1200" height="4" fill="#FFFFFF" fill-opacity="0.9"/>
    <rect x="0" y="10" width="1200" height="6" fill="#138808"/>
    <rect x="44" y="44" width="1112" height="542" rx="28" fill="none" stroke="#E8BA4A" stroke-opacity="0.22" stroke-width="1.5"/>

    <text x="84" y="114" font-family="Segoe UI, Arial, sans-serif" font-size="17" font-weight="700" letter-spacing="3.2" fill="#E8BA4A">${esc(card.eyebrow)}</text>
    <text x="84" y="168" font-family="Segoe UI, Arial, sans-serif" font-size="34" font-weight="700" fill="#FFFFFF">Drona<tspan fill="#FF9B45">IQ</tspan></text>

    <text x="84" y="255" font-family="Georgia, Times New Roman, serif" font-size="56" font-weight="700" fill="#FFFFFF">${esc(card.title1)}</text>
    <text x="84" y="320" font-family="Georgia, Times New Roman, serif" font-size="56" font-weight="700" fill="#FF9B45">${esc(card.title2)}</text>

    <text x="84" y="388" font-family="Segoe UI, Arial, sans-serif" font-size="22" font-weight="400" fill="#D9E2F1">${esc(card.subtitle1)}</text>
    <text x="84" y="420" font-family="Segoe UI, Arial, sans-serif" font-size="22" font-weight="400" fill="#D9E2F1">${esc(card.subtitle2)}</text>

    ${pillsMarkup}

    <line x1="84" y1="538" x2="1116" y2="538" stroke="#FFFFFF" stroke-opacity="0.14" stroke-width="1"/>
    <text x="84" y="568" font-family="Segoe UI, Arial, sans-serif" font-size="18" font-weight="600" fill="#E8BA4A">${esc(card.domain)}</text>
    <text x="1116" y="568" text-anchor="end" font-family="Segoe UI, Arial, sans-serif" font-size="16" font-weight="500" fill="#B8C7E0">Built for Indian K-12 Institutions</text>
  </svg>`;
}

const badgeBuffer = await sharp(readFileSync("public/brand/dronaiq-badge.png")).resize(184, 184).png().toBuffer();

for (const card of CARD_DEFS) {
  const svgBuf = Buffer.from(buildSvg(card), "utf8");
  await sharp(svgBuf)
    .composite([{ input: badgeBuffer, left: 932, top: 88 }])
    .png({ compressionLevel: 9 })
    .toFile(card.file);
}

console.log(`Regenerated ${CARD_DEFS.length} OG PNG cards.`);
