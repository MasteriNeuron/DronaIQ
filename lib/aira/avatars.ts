/**
 * The Aira avatar library: the default DronaIQ assistant plus 30 hand-built avatars (10 male-style, 10 female-style,
 * 10 child-friendly). Each is a small, self-contained SVG on a 96x96 canvas with a transparent background, made to sit
 * in a circular frame and read at 28 px. Gradient ids are prefixed per avatar, so many can share one page.
 * Served as data: URIs (allowed by the CSP's img-src), so there are no extra requests and no external images.
 */

import { nameFaceByKey } from "./name-faces";

export type AvatarGroup = "default" | "male" | "female" | "child";
export interface AvatarDef { id: string; name: string; group: AvatarGroup; svg: string }

// Warm Indian skin tones and inks, shared so the set feels like one family.
const SKIN = ["#E8B58A", "#D39A6A", "#BF8458", "#A86F45"] as const;
const HAIR = "#2A1E1A", HAIR2 = "#3B2A22", INK = "#1E2340";

const svg = (id: string, defs: string, body: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 96 96">${defs ? `<defs>${defs.replaceAll("§", id)}</defs>` : ""}${body.replaceAll("§", id)}</svg>`;
const lg = (name: string, a: string, b: string, x2 = "0", y2 = "1") =>
  `<linearGradient id="§${name}" x1="0" y1="0" x2="${x2}" y2="${y2}"><stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient>`;
const rg = (name: string, a: string, b: string, cx = ".35", cy = ".3") =>
  `<radialGradient id="§${name}" cx="${cx}" cy="${cy}" r=".75"><stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${b}"/></radialGradient>`;
/** Glossy white robot shell (the house style for robot avatars). */
const SHELL = rg("shell", "#FFFFFF", "#D9DEEA");
/** A soft smile and two happy-arc eyes in a dark visor. */
const visorFace = (x: number, y: number, w: number, h: number, eye = "#7FE3FF") =>
  `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${h / 2}" fill="${INK}"/>` +
  `<path d="M${x + w * 0.27} ${y + h * 0.55}q${w * 0.06} -${h * 0.22} ${w * 0.12} 0M${x + w * 0.61} ${y + h * 0.55}q${w * 0.06} -${h * 0.22} ${w * 0.12} 0" stroke="${eye}" stroke-width="3.2" fill="none" stroke-linecap="round"/>` +
  `<path d="M${x + w * 0.42} ${y + h * 0.72}q${w * 0.08} ${h * 0.12} ${w * 0.16} 0" stroke="${eye}" stroke-width="2.4" fill="none" stroke-linecap="round"/>`;
/** A friendly human face: eyes, brows, smile, cheeks. */
const humanFace = (cx: number, cy: number, opts: { lashes?: boolean; glasses?: boolean; cheek?: string } = {}) =>
  `<circle cx="${cx - 8}" cy="${cy}" r="2.6" fill="${INK}"/><circle cx="${cx + 8}" cy="${cy}" r="2.6" fill="${INK}"/>` +
  `<circle cx="${cx - 7.2}" cy="${cy - 0.9}" r=".8" fill="#fff"/><circle cx="${cx + 8.8}" cy="${cy - 0.9}" r=".8" fill="#fff"/>` +
  `<path d="M${cx - 11.5} ${cy - 7}q3.5 -3 7 0M${cx + 4.5} ${cy - 7}q3.5 -3 7 0" stroke="${opts.lashes ? INK : HAIR2}" stroke-width="${opts.lashes ? 1.3 : 1.7}" fill="none" stroke-linecap="round" opacity=".7"/>` +
  `<path d="M${cx - 6} ${cy + 8}q6 5 12 0" stroke="${INK}" stroke-width="2.2" fill="none" stroke-linecap="round"/>` +
  `<circle cx="${cx - 13}" cy="${cy + 6}" r="3" fill="${opts.cheek ?? "#F28B82"}" opacity=".45"/><circle cx="${cx + 13}" cy="${cy + 6}" r="3" fill="${opts.cheek ?? "#F28B82"}" opacity=".45"/>` +
  (opts.glasses ? `<g fill="none" stroke="${INK}" stroke-width="1.8"><circle cx="${cx - 8}" cy="${cy}" r="6"/><circle cx="${cx + 8}" cy="${cy}" r="6"/><path d="M${cx - 2} ${cy}h4"/></g>` : "");

// ---------------------------------------------------------------------------
// Default: the DronaIQ assistant (white glossy robot, dark visor, headphones in DronaIQ navy and gold)
// ---------------------------------------------------------------------------
const DEFAULT: AvatarDef = {
  id: "dronaiq", name: "DronaIQ Aira", group: "default",
  svg: svg("dq", SHELL + lg("gold", "#F2C25B", "#D49B27") + lg("body", "#FFFFFF", "#DCE1EC"),
    `<ellipse cx="48" cy="90" rx="22" ry="4" fill="#0A2142" opacity=".12"/>` +
    `<rect x="41" y="64" width="14" height="12" rx="4" fill="#C9D0DD"/><path d="M26 93q2-20 22-20t22 20z" fill="url(#§body)"/><path d="M40 82h16" stroke="#D49B27" stroke-width="3" stroke-linecap="round"/>` +
    `<path d="M20 44a28 28 0 0 1 56 0" stroke="url(#§gold)" stroke-width="5" fill="none" stroke-linecap="round"/>` +
    `<ellipse cx="48" cy="46" rx="26" ry="24" fill="url(#§shell)"/>` +
    `<rect x="14" y="38" width="10" height="18" rx="5" fill="#0A2142"/><rect x="72" y="38" width="10" height="18" rx="5" fill="#0A2142"/>` +
    `<rect x="16" y="41" width="4" height="12" rx="2" fill="url(#§gold)"/><rect x="76" y="41" width="4" height="12" rx="2" fill="url(#§gold)"/>` +
    visorFace(30, 36, 36, 22) + `<ellipse cx="38" cy="30" rx="8" ry="3" fill="#fff" opacity=".8"/>`),
};

// ---------------------------------------------------------------------------
// Male-style
// ---------------------------------------------------------------------------
const MALE: AvatarDef[] = [
  { id: "m01", name: "Arjun - friendly AI", group: "male", svg: svg("m01", lg("sh", "#4F7BFF", "#2D4FCF"),
    `<path d="M22 94q2-22 26-22t26 22z" fill="url(#§sh)"/><circle cx="48" cy="44" r="21" fill="${SKIN[1]}"/>` +
    `<path d="M27 42q-1-20 21-21q22 0 21 18q-8-9-22-9q-10 1-20 12z" fill="${HAIR}"/>` + humanFace(48, 46) +
    `<path d="M25 46a23 23 0 0 1 46 0" stroke="#1E2340" stroke-width="3" fill="none"/><rect x="21" y="42" width="7" height="12" rx="3" fill="#4F7BFF"/>` +
    `<path d="M24 54q2 8 12 9" stroke="#1E2340" stroke-width="2" fill="none"/><circle cx="37" cy="63" r="2" fill="#4F7BFF"/>`) },
  { id: "m02", name: "Mr Mehta - mentor", group: "male", svg: svg("m02", lg("coat", "#2E3A59", "#1B233A"),
    `<path d="M20 94q3-24 28-24t28 24z" fill="url(#§coat)"/><path d="M40 72l8 10 8-10" fill="#fff"/><path d="M46 78h4l1 12h-6z" fill="#C0392B"/>` +
    `<circle cx="48" cy="44" r="20" fill="${SKIN[2]}"/><path d="M28 40q0-17 20-17t20 15q-6-6-14-6l-4 5-4-5q-10 1-18 8z" fill="${HAIR2}"/>` +
    `<path d="M30 33q2-3 6-4" stroke="#9AA3B5" stroke-width="2" fill="none"/>` + humanFace(48, 45, { glasses: true, cheek: "#D97757" })) },
  { id: "m03", name: "Bolt - tech robot", group: "male", svg: svg("m03", SHELL + lg("cap", "#1FA2FF", "#1557D6"),
    `<path d="M30 92q1-14 18-14t18 14z" fill="#E3E8F2"/><rect x="24" y="26" width="48" height="44" rx="14" fill="url(#§shell)"/>` +
    `<path d="M22 32q4-14 26-14t26 14l-4 4H26z" fill="url(#§cap)"/><path d="M60 31h20q2 2 0 5H66z" fill="#1557D6"/>` +
    `<path d="M48 18V9" stroke="#9AA3B5" stroke-width="2.5"/><circle cx="48" cy="8" r="3.5" fill="#FF6B35"/>` +
    `<rect x="31" y="40" width="34" height="18" rx="6" fill="${INK}"/><rect x="36" y="45" width="8" height="8" rx="2" fill="#34E0A1"/><rect x="52" y="45" width="8" height="8" rx="2" fill="#34E0A1"/>` +
    `<rect x="40" y="62" width="16" height="3" rx="1.5" fill="#B8C0D0"/>`) },
  { id: "m04", name: "Guruji - teacher", group: "male", svg: svg("m04", lg("vest", "#8B5E3C", "#6A4429"),
    `<path d="M20 94q3-24 28-24t28 24z" fill="#F4EFE6"/><path d="M33 74l15 20 15-20q6 3 9 8l-8 12H32l-8-12q3-5 9-8z" fill="url(#§vest)"/>` +
    `<circle cx="48" cy="43" r="20" fill="${SKIN[2]}"/><path d="M29 38q2-16 19-16t19 16q-4-4-10-5q-7 3-18 0q-6 2-10 5z" fill="#5A4A42"/>` +
    `<path d="M30 48q2 20 18 20t18-20q-4 6-8 6l-10-2-10 2q-4 0-8-6z" fill="#6B5B53"/>` +
    `<circle cx="40" cy="44" r="2.4" fill="${INK}"/><circle cx="56" cy="44" r="2.4" fill="${INK}"/><path d="M43 55q5 3 10 0" stroke="#F4EFE6" stroke-width="2" fill="none" stroke-linecap="round"/>`) },
  { id: "m05", name: "Vector - minimal robot", group: "male", svg: svg("m05", lg("face", "#F7F9FC", "#D7DDE8") + lg("glow", "#5B8CFF", "#7B5CFF", "1", "0"),
    `<rect x="18" y="20" width="60" height="52" rx="18" fill="url(#§face)"/><rect x="26" y="28" width="44" height="34" rx="11" fill="${INK}"/>` +
    `<rect x="34" y="39" width="10" height="4" rx="2" fill="url(#§glow)"/><rect x="52" y="39" width="10" height="4" rx="2" fill="url(#§glow)"/>` +
    `<rect x="42" y="50" width="12" height="3" rx="1.5" fill="url(#§glow)"/><rect x="38" y="74" width="20" height="8" rx="4" fill="#C9D0DD"/>` +
    `<rect x="30" y="84" width="36" height="8" rx="4" fill="#E1E6EF"/>`) },
  { id: "m06", name: "Kabir - school buddy", group: "male", svg: svg("m06", lg("shirt", "#FFB020", "#F08A00"),
    `<path d="M22 94q2-22 26-22t26 22z" fill="url(#§shirt)"/><path d="M32 76v18M64 76v18" stroke="#3A5BDC" stroke-width="5" stroke-linecap="round"/>` +
    `<circle cx="48" cy="46" r="22" fill="${SKIN[0]}"/><path d="M25 42q0-20 23-20t23 18H25z" fill="#E8453C"/><path d="M48 40h28q2 4-2 6H48z" fill="#C7322A"/>` +
    `<circle cx="48" cy="23" r="3" fill="#fff"/>` + humanFace(47, 50)) },
  { id: "m07", name: "Nova - blue AI", group: "male", svg: svg("m07", lg("helm", "#FFFFFF", "#DCE6F5") + lg("visor", "#103A8C", "#0B1E4A") + lg("shine", "#5FD3FF", "#2D7BFF", "1", "1"),
    `<path d="M26 92q2-16 22-16t22 16z" fill="#E7EEF8"/><circle cx="48" cy="46" r="27" fill="url(#§helm)"/>` +
    `<path d="M26 48q0-17 22-17t22 17q0 13-22 13t-22-13z" fill="url(#§visor)"/>` +
    `<circle cx="39" cy="47" r="4" fill="url(#§shine)"/><circle cx="57" cy="47" r="4" fill="url(#§shine)"/>` +
    `<path d="M32 38q6-4 14-4" stroke="#fff" stroke-width="2.5" opacity=".5" stroke-linecap="round" fill="none"/><circle cx="48" cy="84" r="3" fill="#2D7BFF"/>`) },
  { id: "m08", name: "Professor - academic guide", group: "male", svg: svg("m08", lg("gown", "#3D2C8D", "#24195A"),
    `<path d="M20 94q3-24 28-24t28 24z" fill="url(#§gown)"/><path d="M42 72l6 8 6-8" fill="#F2C25B"/>` +
    `<circle cx="48" cy="46" r="19" fill="${SKIN[3]}"/><path d="M30 42q1-12 18-12t18 12q-5-3-18-3t-18 3z" fill="${HAIR}"/>` +
    `<path d="M18 28l30-12 30 12-30 12z" fill="#1E2340"/><path d="M33 33v6q15 6 30 0v-6" fill="#1E2340"/><path d="M76 28v14" stroke="#F2C25B" stroke-width="2"/><circle cx="76" cy="44" r="2.5" fill="#F2C25B"/>` +
    humanFace(48, 48, { glasses: true, cheek: "#C96A4A" })) },
  { id: "m09", name: "Orbit - 3D assistant", group: "male", svg: svg("m09", rg("orb", "#7FD0FF", "#1E6FD9") + rg("hi", "#FFFFFF", "#FFFFFF00", ".5", ".5"),
    `<ellipse cx="48" cy="88" rx="20" ry="4" fill="#0B2A5B" opacity=".18"/><circle cx="48" cy="48" r="30" fill="url(#§orb)"/>` +
    `<ellipse cx="38" cy="32" rx="12" ry="7" fill="url(#§hi)" opacity=".7"/>` +
    `<circle cx="17" cy="50" r="6" fill="#0E4DA8"/><circle cx="79" cy="50" r="6" fill="#0E4DA8"/>` +
    visorFace(30, 42, 36, 20, "#FFFFFF")) },
  { id: "m10", name: "Hex - geometric robot", group: "male", svg: svg("m10", lg("hx", "#2BD4C3", "#1B8C9E"),
    `<path d="M48 12l30 17v34L48 80 18 63V29z" fill="url(#§hx)"/><path d="M48 20l23 13v26L48 72 25 59V33z" fill="#0E2E3A"/>` +
    `<path d="M34 42l6-6 6 6M50 42l6-6 6 6" stroke="#9FF7EC" stroke-width="3" fill="none" stroke-linejoin="round"/>` +
    `<path d="M40 56h16l-8 6z" fill="#9FF7EC"/><path d="M38 84h20l-4 8H42z" fill="#1B8C9E"/>`) },
];

// ---------------------------------------------------------------------------
// Female-style
// ---------------------------------------------------------------------------
const FEMALE: AvatarDef[] = [
  { id: "f01", name: "Aira - friendly AI", group: "female", svg: svg("f01", lg("top", "#B26BFF", "#7B3FE4"),
    `<path d="M22 94q2-22 26-22t26 22z" fill="url(#§top)"/><path d="M24 46q-2-26 24-26t24 26v14q-6 6-10 6V46H34v20q-4 0-10-6z" fill="${HAIR}"/>` +
    `<circle cx="48" cy="46" r="19" fill="${SKIN[1]}"/><path d="M29 42q4-16 19-16t19 14q-10-8-20-5q-8 2-18 7z" fill="${HAIR}"/>` +
    humanFace(48, 48, { lashes: true }) + `<path d="M26 46a22 22 0 0 1 44 0" stroke="#E54B9A" stroke-width="3" fill="none"/>` +
    `<rect x="23" y="43" width="6" height="11" rx="3" fill="#E54B9A"/><path d="M26 54q2 8 11 8" stroke="#E54B9A" stroke-width="2" fill="none"/>`) },
  { id: "f02", name: "Ms Iyer - mentor", group: "female", svg: svg("f02", lg("saree", "#0F8B8D", "#0A5E60"),
    `<path d="M20 94q3-24 28-24t28 24z" fill="url(#§saree)"/><path d="M30 76q14 10 36-4l2 8q-20 12-40 2z" fill="#F2C25B"/>` +
    `<circle cx="48" cy="20" r="9" fill="${HAIR}"/><circle cx="48" cy="45" r="19" fill="${SKIN[2]}"/>` +
    `<path d="M29 43q0-18 19-18t19 18q-6-10-19-10t-19 10z" fill="${HAIR}"/><circle cx="48" cy="35" r="1.8" fill="#C0392B"/>` +
    humanFace(48, 47, { lashes: true, cheek: "#D97757" }) + `<circle cx="29" cy="53" r="2.5" fill="#F2C25B"/><circle cx="67" cy="53" r="2.5" fill="#F2C25B"/>`) },
  { id: "f03", name: "Pixie - robot with headphones", group: "female", svg: svg("f03", SHELL + lg("pink", "#FF8FC4", "#E8458F"),
    `<path d="M30 92q1-14 18-14t18 14z" fill="#EEF0F6"/><path d="M20 46a28 28 0 0 1 56 0" stroke="url(#§pink)" stroke-width="5" fill="none"/>` +
    `<ellipse cx="48" cy="48" rx="25" ry="23" fill="url(#§shell)"/><rect x="14" y="40" width="10" height="18" rx="5" fill="url(#§pink)"/><rect x="72" y="40" width="10" height="18" rx="5" fill="url(#§pink)"/>` +
    visorFace(31, 39, 34, 20, "#FFB6E1") + `<path d="M54 24l6-6 2 7 7 1-6 5z" fill="#FFC21A"/>`) },
  { id: "f04", name: "Ananya ma'am - teacher", group: "female", svg: svg("f04", lg("kurta", "#FF7A59", "#E5533A"),
    `<path d="M20 94q3-24 28-24t28 24z" fill="url(#§kurta)"/><path d="M26 44q-4-24 22-24t22 24l2 30q-6 2-10-2l-2-28H36l-2 28q-4 4-10 2z" fill="${HAIR2}"/>` +
    `<circle cx="48" cy="45" r="19" fill="${SKIN[1]}"/><path d="M29 42q2-16 19-16t19 14q-8-8-19-8q-12 2-19 10z" fill="${HAIR2}"/>` +
    humanFace(48, 47, { lashes: true, glasses: true }) + `<rect x="64" y="70" width="4" height="22" rx="1" fill="#FFC21A" transform="rotate(20 66 81)"/>`) },
  { id: "f05", name: "Luma - minimal robot", group: "female", svg: svg("f05", lg("oval", "#FFFFFF", "#E6E2F2") + lg("ln", "#C084FC", "#F472B6", "1", "0"),
    `<ellipse cx="48" cy="46" rx="26" ry="30" fill="url(#§oval)"/><ellipse cx="48" cy="46" rx="19" ry="21" fill="#221B3A"/>` +
    `<path d="M36 44q4-5 8 0M52 44q4-5 8 0" stroke="url(#§ln)" stroke-width="3" fill="none" stroke-linecap="round"/>` +
    `<path d="M35 40l-3-3M61 40l3-3" stroke="url(#§ln)" stroke-width="2" stroke-linecap="round"/><path d="M43 54q5 4 10 0" stroke="url(#§ln)" stroke-width="2.5" fill="none" stroke-linecap="round"/>` +
    `<circle cx="48" cy="14" r="3" fill="url(#§ln)"/><path d="M36 82h24" stroke="#E6E2F2" stroke-width="6" stroke-linecap="round"/>`) },
  { id: "f06", name: "Meera - cheerful buddy", group: "female", svg: svg("f06", lg("dress", "#22C3A6", "#119B82"),
    `<path d="M22 94q2-22 26-22t26 22z" fill="url(#§dress)"/><circle cx="20" cy="38" r="9" fill="${HAIR}"/><circle cx="76" cy="38" r="9" fill="${HAIR}"/>` +
    `<circle cx="20" cy="30" r="3.5" fill="#FF5A8A"/><circle cx="76" cy="30" r="3.5" fill="#FF5A8A"/>` +
    `<circle cx="48" cy="47" r="22" fill="${SKIN[0]}"/><path d="M26 44q2-22 22-22t22 22q-8-10-22-10t-22 10z" fill="${HAIR}"/>` + humanFace(48, 50, { lashes: true })) },
  { id: "f07", name: "Iris - pastel AI", group: "female", svg: svg("f07", lg("holo", "#A5B4FC", "#F9A8D4", "1", "1") + rg("core", "#FFFFFF", "#EDE9FE"),
    `<circle cx="48" cy="48" r="30" fill="url(#§holo)"/><circle cx="48" cy="50" r="22" fill="url(#§core)"/>` +
    `<circle cx="40" cy="48" r="3" fill="#4C1D95"/><circle cx="56" cy="48" r="3" fill="#4C1D95"/><path d="M42 57q6 4 12 0" stroke="#4C1D95" stroke-width="2.2" fill="none" stroke-linecap="round"/>` +
    `<g transform="translate(64 22)"><circle r="4" fill="#FDE68A"/><circle cx="0" cy="-6" r="3.5" fill="#F9A8D4"/><circle cx="6" cy="0" r="3.5" fill="#F9A8D4"/><circle cx="0" cy="6" r="3.5" fill="#F9A8D4"/><circle cx="-6" cy="0" r="3.5" fill="#F9A8D4"/></g>`) },
  { id: "f08", name: "Dr Saira - academic guide", group: "female", svg: svg("f08", lg("gown", "#7A1F3D", "#4E1327"),
    `<path d="M20 94q3-24 28-24t28 24z" fill="url(#§gown)"/><path d="M62 50q8 16 2 34" stroke="${HAIR}" stroke-width="7" fill="none" stroke-linecap="round"/>` +
    `<circle cx="48" cy="47" r="19" fill="${SKIN[3]}"/><path d="M29 44q1-12 19-12t19 12q-5-4-19-4t-19 4z" fill="${HAIR}"/>` +
    `<path d="M18 30l30-12 30 12-30 12z" fill="#1E2340"/><path d="M33 35v6q15 6 30 0v-6" fill="#1E2340"/><path d="M76 30v14" stroke="#F2C25B" stroke-width="2"/><circle cx="76" cy="46" r="2.5" fill="#F2C25B"/>` +
    humanFace(48, 50, { lashes: true, cheek: "#C96A4A" })) },
  { id: "f09", name: "Bloom - 3D assistant", group: "female", svg: svg("f09", rg("cap", "#FFD1E8", "#F06AA8") + rg("hi", "#FFFFFF", "#FFFFFF00", ".5", ".5"),
    `<ellipse cx="48" cy="88" rx="18" ry="4" fill="#7A1B4A" opacity=".16"/><rect x="20" y="18" width="56" height="64" rx="28" fill="url(#§cap)"/>` +
    `<path d="M24 34q10-14 24-14t24 14q-12-4-24 2q-12-6-24-2z" fill="#C2337A"/><ellipse cx="36" cy="30" rx="8" ry="4" fill="url(#§hi)" opacity=".6"/>` +
    visorFace(30, 42, 36, 22, "#FFE3F1")) },
  { id: "f10", name: "Gem - geometric robot", group: "female", svg: svg("f10", lg("dm", "#FDBA74", "#F43F5E", "1", "1"),
    `<path d="M48 10l30 36-30 36-30-36z" fill="url(#§dm)"/><path d="M48 22l20 24-20 24-20-24z" fill="#3B0A1F"/>` +
    `<circle cx="41" cy="44" r="4" fill="#FFE4E6"/><circle cx="55" cy="44" r="4" fill="#FFE4E6"/><path d="M43 54q5 4 10 0" stroke="#FFE4E6" stroke-width="2.4" fill="none" stroke-linecap="round"/>` +
    `<path d="M38 86h20" stroke="#F43F5E" stroke-width="6" stroke-linecap="round"/>`) },
];

// ---------------------------------------------------------------------------
// Child-friendly
// ---------------------------------------------------------------------------
const CHILD: AvatarDef[] = [
  { id: "c01", name: "Tinku - robot kid", group: "child", svg: svg("c01", lg("box", "#FFE27A", "#FFB800"),
    `<path d="M48 22V12" stroke="#8A6B00" stroke-width="3"/><circle cx="48" cy="10" r="5" fill="#FF5A5F"/>` +
    `<rect x="22" y="22" width="52" height="44" rx="12" fill="url(#§box)"/><rect x="30" y="32" width="36" height="22" rx="8" fill="#fff"/>` +
    `<circle cx="40" cy="43" r="4" fill="${INK}"/><circle cx="56" cy="43" r="4" fill="${INK}"/><path d="M44 50q4 3 8 0" stroke="${INK}" stroke-width="2" fill="none" stroke-linecap="round"/>` +
    `<rect x="32" y="70" width="32" height="20" rx="8" fill="#38BDF8"/><circle cx="48" cy="80" r="4" fill="#fff"/>`) },
  { id: "c02", name: "Rohan - schoolboy", group: "child", svg: svg("c02", lg("uni", "#FFFFFF", "#E4E9F2"),
    `<path d="M22 94q2-22 26-22t26 22z" fill="url(#§uni)"/><path d="M46 74h4l2 18h-8z" fill="#1F4FD1"/>` +
    `<circle cx="48" cy="47" r="22" fill="${SKIN[1]}"/><path d="M26 44q0-22 24-22q18 0 20 16q-14-6-26-2q-10 3-18 8z" fill="${HAIR}"/>` + humanFace(48, 50)) },
  { id: "c03", name: "Diya - schoolgirl", group: "child", svg: svg("c03", lg("uni", "#FFFFFF", "#E4E9F2"),
    `<path d="M22 94q2-22 26-22t26 22z" fill="url(#§uni)"/><path d="M38 74l10 6 10-6v8l-10 4-10-4z" fill="#D6336C"/>` +
    `<path d="M24 40q-6 18 0 34" stroke="${HAIR}" stroke-width="8" fill="none" stroke-linecap="round"/><path d="M72 40q6 18 0 34" stroke="${HAIR}" stroke-width="8" fill="none" stroke-linecap="round"/>` +
    `<path d="M18 40l6 4 6-4-6-3z" fill="#FF5A8A"/><path d="M66 40l6 4 6-4-6-3z" fill="#FF5A8A"/>` +
    `<circle cx="48" cy="47" r="22" fill="${SKIN[0]}"/><path d="M26 44q2-22 22-22t22 22q-10-12-22-12t-22 12z" fill="${HAIR}"/>` + humanFace(48, 50, { lashes: true })) },
  { id: "c04", name: "Sitara - astronaut robot", group: "child", svg: svg("c04", SHELL + lg("vis", "#5B7CFF", "#2E1F8F", "1", "1"),
    `<path d="M28 92q1-14 20-14t20 14z" fill="#F1F3F8"/><circle cx="48" cy="46" r="28" fill="url(#§shell)"/>` +
    `<circle cx="48" cy="48" r="19" fill="url(#§vis)"/><circle cx="41" cy="47" r="3.5" fill="#fff"/><circle cx="55" cy="47" r="3.5" fill="#fff"/>` +
    `<path d="M43 55q5 4 10 0" stroke="#fff" stroke-width="2.2" fill="none" stroke-linecap="round"/><path d="M37 38q4-4 10-4" stroke="#fff" stroke-width="2" opacity=".6" fill="none" stroke-linecap="round"/>` +
    `<path d="M74 16l2.5 5 5.5.8-4 3.9 1 5.5-5-2.6-5 2.6 1-5.5-4-3.9 5.5-.8z" fill="#FFC21A"/>`) },
  { id: "c05", name: "Rainbow - preschool pal", group: "child", svg: svg("c05", lg("rb", "#FF8A65", "#BA68C8", "1", "1"),
    `<path d="M14 58a34 34 0 0 1 68 0" stroke="#FF6B6B" stroke-width="5" fill="none"/><path d="M20 58a28 28 0 0 1 56 0" stroke="#FFC21A" stroke-width="5" fill="none"/>` +
    `<path d="M26 58a22 22 0 0 1 44 0" stroke="#4ADE80" stroke-width="5" fill="none"/>` +
    `<ellipse cx="48" cy="66" rx="24" ry="20" fill="url(#§rb)"/><circle cx="40" cy="64" r="3.5" fill="#fff"/><circle cx="56" cy="64" r="3.5" fill="#fff"/>` +
    `<circle cx="40.5" cy="64.5" r="1.8" fill="${INK}"/><circle cx="56.5" cy="64.5" r="1.8" fill="${INK}"/><path d="M43 72q5 4 10 0" stroke="#fff" stroke-width="2.4" fill="none" stroke-linecap="round"/>`) },
  { id: "c06", name: "Miko - cat robot", group: "child", svg: svg("c06", SHELL + lg("ear", "#FFB3C7", "#FF7AA2"),
    `<path d="M24 34l4-20 14 12zM72 34l-4-20-14 12z" fill="url(#§shell)"/><path d="M28 28l2-9 6 6zM68 28l-2-9-6 6z" fill="url(#§ear)"/>` +
    `<ellipse cx="48" cy="50" rx="27" ry="24" fill="url(#§shell)"/>` + visorFace(31, 40, 34, 20, "#9BF6D2") +
    `<path d="M20 54h-8M20 58l-7 3M76 54h8M76 58l7 3" stroke="#B8C0D0" stroke-width="1.8" stroke-linecap="round"/>`) },
  { id: "c07", name: "Bhalu - teddy AI", group: "child", svg: svg("c07", rg("fur", "#D9A066", "#A86F45"),
    `<circle cx="24" cy="26" r="11" fill="#A86F45"/><circle cx="72" cy="26" r="11" fill="#A86F45"/><circle cx="24" cy="26" r="5" fill="#F2C9A0"/><circle cx="72" cy="26" r="5" fill="#F2C9A0"/>` +
    `<circle cx="48" cy="50" r="30" fill="url(#§fur)"/><ellipse cx="48" cy="60" rx="13" ry="10" fill="#F2C9A0"/>` +
    `<circle cx="38" cy="46" r="3.2" fill="${INK}"/><circle cx="58" cy="46" r="3.2" fill="${INK}"/><ellipse cx="48" cy="56" rx="4" ry="3" fill="${INK}"/>` +
    `<path d="M44 63q4 3 8 0" stroke="${INK}" stroke-width="2" fill="none" stroke-linecap="round"/><path d="M48 88l-6-6a4 4 0 0 1 6-5a4 4 0 0 1 6 5z" fill="#FF5A8A"/>`) },
  { id: "c08", name: "Veer - little explorer", group: "child", svg: svg("c08", lg("hat", "#C9A46B", "#9C7B47") + lg("shirt", "#4ADE80", "#16A34A"),
    `<path d="M22 94q2-22 26-22t26 22z" fill="url(#§shirt)"/><circle cx="48" cy="48" r="21" fill="${SKIN[2]}"/>` +
    `<path d="M14 36q34-8 68 0q-4 4-12 3l-22-1-22 1q-8 1-12-3z" fill="url(#§hat)"/><path d="M28 36q2-16 20-16t20 16z" fill="url(#§hat)"/><path d="M28 32h40" stroke="#6B4E26" stroke-width="3"/>` +
    humanFace(48, 51, { cheek: "#D97757" }) + `<g transform="translate(60 74)"><circle r="5" fill="${INK}"/><circle cx="10" r="5" fill="${INK}"/><circle r="2.5" fill="#7FD0FF"/><circle cx="10" r="2.5" fill="#7FD0FF"/></g>`) },
  { id: "c09", name: "Ullu - wise owl", group: "child", svg: svg("c09", rg("owl", "#A78BFA", "#6D28D9") + lg("belly", "#FDE68A", "#FBBF24"),
    `<path d="M22 26l10 8M74 26l-10 8" stroke="#6D28D9" stroke-width="6" stroke-linecap="round"/><ellipse cx="48" cy="52" rx="28" ry="32" fill="url(#§owl)"/>` +
    `<ellipse cx="48" cy="66" rx="16" ry="14" fill="url(#§belly)"/><circle cx="37" cy="44" r="10" fill="#fff"/><circle cx="59" cy="44" r="10" fill="#fff"/>` +
    `<circle cx="38" cy="45" r="5" fill="${INK}"/><circle cx="58" cy="45" r="5" fill="${INK}"/><circle cx="39.5" cy="43.5" r="1.6" fill="#fff"/><circle cx="59.5" cy="43.5" r="1.6" fill="#fff"/>` +
    `<path d="M44 54l4 6 4-6z" fill="#F59E0B"/>`) },
  { id: "c10", name: "Blocks - shape robot", group: "child", svg: svg("c10", "",
    `<path d="M48 8l14 16H34z" fill="#FF5A5F"/><rect x="26" y="24" width="44" height="34" rx="10" fill="#38BDF8"/>` +
    `<circle cx="39" cy="40" r="5" fill="#fff"/><circle cx="57" cy="40" r="5" fill="#fff"/><circle cx="39" cy="41" r="2.4" fill="${INK}"/><circle cx="57" cy="41" r="2.4" fill="${INK}"/>` +
    `<path d="M42 50q6 4 12 0" stroke="#fff" stroke-width="2.4" fill="none" stroke-linecap="round"/><circle cx="48" cy="74" r="16" fill="#FFC21A"/><rect x="42" y="68" width="12" height="12" rx="3" fill="#4ADE80"/>`) },
];

export const AVATARS: readonly AvatarDef[] = [DEFAULT, ...MALE, ...FEMALE, ...CHILD];
const BY_ID = new Map(AVATARS.map((a) => [a.id, a]));
export const avatarById = (id: string) => BY_ID.get(id);
export const avatarsInGroup = (g: AvatarGroup) => AVATARS.filter((a) => a.group === g);

/** data: URI for an avatar (UTF-8, percent-encoded; about 15% smaller than base64 for SVG). */
export function avatarDataUri(svgText: string): string {
  return `data:image/svg+xml,${encodeURIComponent(svgText).replace(/%20/g, " ").replace(/%3D/g, "=").replace(/%3A/g, ":").replace(/%2F/g, "/")}`;
}

/** The avatar a school shows: its upload, its name face, its pick, or the DronaIQ default. */
export function resolveAvatar(key: string | null | undefined, custom?: { mime: string; data: string } | null): string {
  if (key === "custom" && custom) return `data:${custom.mime};base64,${custom.data}`;
  const face = key ? nameFaceByKey(key) : undefined;
  if (face) return avatarDataUri(face.svg);
  return avatarDataUri((BY_ID.get(key ?? "") ?? DEFAULT).svg);
}
