/** Small, dependency-free colour maths for school-site palettes: mixing, WCAG contrast, and readable text on a fill. */

type RGB = [number, number, number];

export function hexToRgb(hex: string): RGB {
  const h = hex.replace("#", "");
  const n = parseInt(h.length === 3 ? h.split("").map((c) => c + c).join("") : h, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export function rgbToHex([r, g, b]: RGB): string {
  return `#${[r, g, b].map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, "0")).join("").toUpperCase()}`;
}

/** a mixed with b; t = share of b (0 = a, 1 = b). */
export function mix(a: string, b: string, t: number): string {
  const x = hexToRgb(a), y = hexToRgb(b);
  return rgbToHex([x[0] + (y[0] - x[0]) * t, x[1] + (y[1] - x[1]) * t, x[2] + (y[2] - x[2]) * t]);
}

function channel(v: number): number {
  const s = v / 255;
  return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
}

export function luminance(hex: string): number {
  const [r, g, b] = hexToRgb(hex);
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

/** WCAG 2 contrast ratio, 1 to 21. */
export function contrast(a: string, b: string): number {
  const la = luminance(a), lb = luminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

export const isDark = (hex: string) => luminance(hex) < 0.2;

/** White or a near-black ink, whichever reads better on the fill. */
export function onColor(fill: string, light = "#FFFFFF", dark = "#111827"): string {
  return contrast(fill, light) >= contrast(fill, dark) ? light : dark;
}

/**
 * The same hue moved toward black (on a light background) or white (on a dark one) until it reads at the target
 * ratio against the background, so an accent can also be used for text.
 */
export function inkOn(color: string, bg: string, target = 4.5): string {
  if (contrast(color, bg) >= target) return color;
  const toward = isDark(bg) ? "#FFFFFF" : "#000000";
  for (let t = 0.05; t <= 1; t += 0.05) {
    const c = mix(color, toward, t);
    if (contrast(c, bg) >= target) return c;
  }
  return toward;
}

export function withAlpha(hex: string, alpha: number): string {
  const [r, g, b] = hexToRgb(hex);
  return `rgb(${r} ${g} ${b} / ${alpha})`;
}

/**
 * A fill colour and its label, adjusted just enough (a few percent darker or lighter) that the label reads at the
 * target ratio, so a brand colour can stay a button colour without losing legibility.
 */
export function fillWithLabel(fill: string, target = 4.5): { fill: string; label: string } {
  let f = fill;
  for (let i = 0; i < 20; i++) {
    const label = onColor(f);
    if (contrast(f, label) >= target) return { fill: f, label };
    f = mix(f, label === "#FFFFFF" ? "#000000" : "#FFFFFF", 0.04);
  }
  return { fill: f, label: onColor(f) };
}

/** Hue in degrees and saturation 0..1 (HSL), for picking colours that sit apart on the wheel. */
export function hueSat(hex: string): { h: number; s: number } {
  const [r, g, b] = hexToRgb(hex).map((v) => v / 255) as RGB;
  const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min, l = (max + min) / 2;
  if (d === 0) return { h: 0, s: 0 };
  const s = d / (1 - Math.abs(2 * l - 1));
  const h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return { h: (h * 60 + 360) % 360, s };
}

export const hueGap = (a: number, b: number) => { const d = Math.abs(a - b) % 360; return d > 180 ? 360 - d : d; };
