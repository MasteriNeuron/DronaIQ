/**
 * Validates a school's own chatbot avatar: at most 10 KB, SVG, WebP or PNG, square-ish, sensible size.
 * The type is decided by the file's bytes, never by its name or the browser's claim. An SVG is not filtered but
 * rebuilt: only allow-listed elements and attributes are copied into a fresh document, so scripts, event handlers,
 * external references, styles and entities cannot survive. (It is also only ever shown through <img>, where SVG
 * scripts never run: two independent guards.)
 */

export const AVATAR_MAX_BYTES = 10 * 1024;
export type AvatarMime = "image/svg+xml" | "image/webp" | "image/png";
export type AvatarResult = { ok: true; mime: AvatarMime; base64: string; width: number; height: number } | { ok: false; error: string };

const ELEMENTS = new Set(["svg", "g", "path", "rect", "circle", "ellipse", "line", "polyline", "polygon", "defs",
  "lineargradient", "radialgradient", "stop", "clippath", "mask", "title", "desc", "use"]);
const ATTRS = new Set(["viewbox", "width", "height", "x", "y", "x1", "y1", "x2", "y2", "cx", "cy", "r", "rx", "ry", "d", "points",
  "fill", "fill-opacity", "fill-rule", "clip-rule", "stroke", "stroke-width", "stroke-linecap", "stroke-linejoin", "stroke-opacity",
  "stroke-dasharray", "stroke-miterlimit", "opacity", "transform", "id", "offset", "stop-color", "stop-opacity", "gradientunits",
  "gradienttransform", "fx", "fy", "clip-path", "mask", "href", "xlink:href", "preserveaspectratio", "xmlns", "xmlns:xlink", "version"]);
// Paint and reference values may only point inside the same file.
const SAFE_VALUE = /^[#\w\s.,%()+\-/:;]*$/;

function dims(n: number) { return n >= 32 && n <= 2048; }
const squareish = (w: number, h: number) => w > 0 && h > 0 && w / h >= 0.8 && w / h <= 1.25;

export function sanitizeSvg(text: string): { svg: string; width: number; height: number } | null {
  if (/<!(doctype|entity)|<\?xml-stylesheet|<!\[cdata\[/i.test(text)) return null;
  const body = text.replace(/^﻿?\s*(<\?xml[^>]*\?>)?\s*/, "").replace(/<!--[\s\S]*?-->/g, "");
  const tag = /<(\/?)([a-zA-Z][\w:-]*)((?:\s+[\w:-]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>/g;
  const out: string[] = [];
  const stack: string[] = [];
  let last = 0, sawRoot = false, w = 0, h = 0;
  for (let m = tag.exec(body); m; m = tag.exec(body)) {
    const between = body.slice(last, m.index);
    const inText = stack.at(-1) === "title" || stack.at(-1) === "desc";
    if (between.trim() && !inText) return null; // stray text or a tag the pattern could not read
    if (inText && between.trim()) out.push(between.replace(/[<>&]/g, ""));
    last = tag.lastIndex;
    const [, closing, rawName, rawAttrs = "", selfClose] = m;
    const name = rawName!.toLowerCase();
    if (!ELEMENTS.has(name)) return null;
    if (closing) {
      if (stack.pop() !== name) return null;
      out.push(`</${rawName}>`);
      continue;
    }
    if (!sawRoot && name !== "svg") return null;
    sawRoot = true;
    const attrs: string[] = [];
    for (const a of rawAttrs.matchAll(/([\w:-]+)\s*=\s*("([^"]*)"|'([^']*)')/g)) {
      const key = a[1]!.toLowerCase(), value = (a[3] ?? a[4] ?? "").trim();
      if (!ATTRS.has(key)) return null; // includes every on* handler and style
      if (!SAFE_VALUE.test(value)) return null;
      if ((key === "href" || key === "xlink:href") && !/^#[\w-]+$/.test(value)) return null;
      if (/url\(/i.test(value) && !/^url\(#[\w-]+\)$/.test(value)) return null;
      if (/(javascript|data|vbscript)\s*:/i.test(value)) return null;
      if (key === "xmlns" && value !== "http://www.w3.org/2000/svg") return null;
      if (key === "xmlns:xlink" && value !== "http://www.w3.org/1999/xlink") return null;
      if (name === "svg" && key === "viewbox") { const v = value.split(/[\s,]+/).map(Number); w = v[2] ?? 0; h = v[3] ?? 0; }
      if (name === "svg" && key === "width" && !w) w = parseFloat(value);
      if (name === "svg" && key === "height" && !h) h = parseFloat(value);
      attrs.push(`${a[1]}="${value}"`);
    }
    if (name === "svg" && !attrs.some((a) => a.startsWith("xmlns="))) attrs.unshift('xmlns="http://www.w3.org/2000/svg"');
    out.push(`<${rawName}${attrs.length ? " " + attrs.join(" ") : ""}${selfClose ? "/" : ""}>`);
    if (!selfClose) stack.push(name);
  }
  if (body.slice(last).trim() || stack.length || !sawRoot) return null;
  if (!squareish(w, h)) return null;
  return { svg: out.join(""), width: w, height: h };
}

function pngSize(b: Uint8Array): [number, number] | null {
  const sig = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  if (b.length < 33 || sig.some((v, i) => b[i] !== v)) return null;
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  if (String.fromCharCode(...b.slice(12, 16)) !== "IHDR") return null;
  return [dv.getUint32(16), dv.getUint32(20)];
}

function webpSize(b: Uint8Array): [number, number] | null {
  const s = (i: number, n: number) => String.fromCharCode(...b.slice(i, i + n));
  if (b.length < 30 || s(0, 4) !== "RIFF" || s(8, 4) !== "WEBP") return null;
  const kind = s(12, 4);
  if (kind === "VP8 ") return [(b[26]! | (b[27]! << 8)) & 0x3fff, (b[28]! | (b[29]! << 8)) & 0x3fff];
  if (kind === "VP8L") { const v = b[21]! | (b[22]! << 8) | (b[23]! << 16) | (b[24]! << 24); return [(v & 0x3fff) + 1, ((v >> 14) & 0x3fff) + 1]; }
  if (kind === "VP8X") return [1 + (b[24]! | (b[25]! << 8) | (b[26]! << 16)), 1 + (b[27]! | (b[28]! << 8) | (b[29]! << 16))];
  return null;
}

const toB64 = (b: Uint8Array) => Buffer.from(b).toString("base64");

export function validateAvatar(bytes: Uint8Array): AvatarResult {
  if (bytes.length === 0) return { ok: false, error: "The file is empty." };
  if (bytes.length > AVATAR_MAX_BYTES) return { ok: false, error: `The file is ${(bytes.length / 1024).toFixed(1)} KB. The limit is 10 KB.` };
  const png = pngSize(bytes);
  if (png) {
    if (!dims(png[0]) || !dims(png[1]) || !squareish(png[0], png[1])) return { ok: false, error: "Use a square image between 32 and 2048 pixels." };
    return { ok: true, mime: "image/png", base64: toB64(bytes), width: png[0], height: png[1] };
  }
  const webp = webpSize(bytes);
  if (webp) {
    if (!dims(webp[0]) || !dims(webp[1]) || !squareish(webp[0], webp[1])) return { ok: false, error: "Use a square image between 32 and 2048 pixels." };
    return { ok: true, mime: "image/webp", base64: toB64(bytes), width: webp[0], height: webp[1] };
  }
  const text = new TextDecoder("utf-8", { fatal: false }).decode(bytes);
  if (/^﻿?\s*(<\?xml[^>]*\?>\s*)?(<!--[\s\S]*?-->\s*)*<svg[\s>]/i.test(text)) {
    const clean = sanitizeSvg(text);
    if (!clean) return { ok: false, error: "This SVG has parts that are not allowed (scripts, styles, links or unusual elements). Export a plain SVG and try again." };
    const out = new TextEncoder().encode(clean.svg);
    if (out.length > AVATAR_MAX_BYTES) return { ok: false, error: "The cleaned SVG is over 10 KB." };
    return { ok: true, mime: "image/svg+xml", base64: toB64(out), width: clean.width, height: clean.height };
  }
  return { ok: false, error: "Upload an SVG, WebP or PNG image." };
}
