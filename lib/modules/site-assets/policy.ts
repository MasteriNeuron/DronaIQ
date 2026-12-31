/** What a website asset may be. Mirrors the database rules; the database re-checks every one of them. */
export const ASSET_TYPES = {
  "image/jpeg": { ext: ["jpg", "jpeg"], canonical: "jpg", maxBytes: 8 * 1024 * 1024, image: true },
  "image/png": { ext: ["png"], canonical: "png", maxBytes: 8 * 1024 * 1024, image: true },
  "image/webp": { ext: ["webp"], canonical: "webp", maxBytes: 8 * 1024 * 1024, image: true },
  "image/avif": { ext: ["avif"], canonical: "avif", maxBytes: 8 * 1024 * 1024, image: true },
  "application/pdf": { ext: ["pdf"], canonical: "pdf", maxBytes: 15 * 1024 * 1024, image: false },
  "video/mp4": { ext: ["mp4"], canonical: "mp4", maxBytes: 100 * 1024 * 1024, image: false },
} as const;
export type AssetMime = keyof typeof ASSET_TYPES;
export const ASSET_CATEGORIES = ["school_logo", "campus_logo", "banner", "gallery", "event", "circular_attachment", "disclosure_document", "page_image", "public_document", "private_document", "other"] as const;
export type AssetCategory = (typeof ASSET_CATEGORIES)[number];

export const MAX_PIXELS = 100_000_000;
export const MAX_SIDE = 20_000;
/** A file name that carries an executable or active-content extension anywhere in it is refused, even before a harmless final extension. */
const DANGEROUS_SEGMENT = /\.(php\d?|phtml|phar|exe|dll|bat|cmd|com|scr|msi|sh|bash|ps1|js|mjs|cjs|jar|html?|xhtml|svg|swf|asp|aspx|jsp|cgi|py|pl|rb|wasm)(?=\.|$)/i;

export class AssetPolicyError extends Error {
  constructor(message: string, readonly code: "type" | "size" | "name" | "signature" | "dimensions" | "extension") { super(message); this.name = "AssetPolicyError"; }
}

export const extensionOf = (name: string): string => { const m = /\.([A-Za-z0-9]{1,8})$/.exec(name.trim()); return m ? m[1]!.toLowerCase() : ""; };

/** Lower-case letters, digits, dot, dash and underscore only; no path parts; bounded length. Never used as the storage key. */
export function normaliseFilename(name: string): string {
  const base = name.replace(/\\/g, "/").split("/").pop() ?? "";
  const clean = base.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9._]+/g, "-").replace(/\.{2,}/g, ".").replace(/-+\./g, ".").replace(/\.-+/g, ".").replace(/^[-.]+|[-]+$/g, "");
  return clean.slice(0, 80) || "file";
}

export function validateUploadRequest(i: { category: string; mime: string; size: number; filename: string }): { mime: AssetMime; safeName: string } {
  const rule = (ASSET_TYPES as Record<string, (typeof ASSET_TYPES)[AssetMime]>)[i.mime];
  if (!rule) throw new AssetPolicyError("this file type is not allowed", "type");
  if (!(ASSET_CATEGORIES as readonly string[]).includes(i.category)) throw new AssetPolicyError("unknown asset category", "type");
  if (!Number.isInteger(i.size) || i.size <= 0 || i.size > rule.maxBytes) throw new AssetPolicyError("file size is not allowed", "size");
  if (/[\u0000-\u001f\u007f]/.test(i.filename) || i.filename.length > 200) throw new AssetPolicyError("file name is not allowed", "name");
  if (/[\\/]|\.\./.test(i.filename)) throw new AssetPolicyError("file name must not contain path parts", "name");
  if (DANGEROUS_SEGMENT.test(i.filename)) throw new AssetPolicyError("file name contains an executable or active-content extension", "name");
  if (!(rule.ext as readonly string[]).includes(extensionOf(i.filename))) throw new AssetPolicyError("file extension does not match the file type", "extension");
  if (i.category === "private_document" && i.mime.startsWith("video/")) throw new AssetPolicyError("combination not allowed", "type");
  return { mime: i.mime as AssetMime, safeName: normaliseFilename(i.filename) };
}

const startsWith = (b: Uint8Array, sig: number[], at = 0) => sig.every((v, i) => b[at + i] === v);
const ascii = (b: Uint8Array, from: number, to: number) => String.fromCharCode(...b.slice(from, to));

/** Identifies a file by its first bytes. Returns null for anything that is not one of the allowed types. */
export function sniffMime(b: Uint8Array): AssetMime | null {
  if (b.length >= 3 && startsWith(b, [0xff, 0xd8, 0xff])) return "image/jpeg";
  if (b.length >= 8 && startsWith(b, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return "image/png";
  if (b.length >= 12 && ascii(b, 0, 4) === "RIFF" && ascii(b, 8, 12) === "WEBP") return "image/webp";
  if (b.length >= 5 && ascii(b, 0, 5) === "%PDF-") return "application/pdf";
  if (b.length >= 12 && ascii(b, 4, 8) === "ftyp") return /^(avif|avis)$/.test(ascii(b, 8, 12)) ? "image/avif" : /^(isom|iso2|mp41|mp42|avc1|dash|M4V )$/.test(ascii(b, 8, 12)) ? "video/mp4" : null;
  return null;
}

/** Width and height from the file header (no decoding, so a decompression bomb cannot exhaust memory). Null when not an image or not readable. */
export function imageSize(b: Uint8Array, mime: string): { width: number; height: number } | null {
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  if (mime === "image/png" && b.length >= 24) return { width: dv.getUint32(16), height: dv.getUint32(20) };
  if (mime === "image/jpeg") {
    let i = 2;
    while (i + 9 < b.length) {
      if (b[i] !== 0xff) { i++; continue; }
      const marker = b[i + 1]!;
      if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) return { height: dv.getUint16(i + 5), width: dv.getUint16(i + 7) };
      if (marker === 0xd8 || (marker >= 0xd0 && marker <= 0xd7) || marker === 0x01) { i += 2; continue; }
      i += 2 + dv.getUint16(i + 2);
    }
    return null;
  }
  if (mime === "image/webp" && b.length >= 30) {
    const kind = ascii(b, 12, 16);
    if (kind === "VP8X") return { width: 1 + (b[24]! | (b[25]! << 8) | (b[26]! << 16)), height: 1 + (b[27]! | (b[28]! << 8) | (b[29]! << 16)) };
    if (kind === "VP8L") { const v = dv.getUint32(21, true); return { width: 1 + (v & 0x3fff), height: 1 + ((v >> 14) & 0x3fff) }; }
    if (kind === "VP8 ") return { width: dv.getUint16(26, true) & 0x3fff, height: dv.getUint16(28, true) & 0x3fff };
  }
  return null;
}

export function checkDimensions(d: { width: number; height: number } | null, isImage: boolean): void {
  if (!isImage) return;
  if (!d || d.width < 1 || d.height < 1) throw new AssetPolicyError("image size could not be read", "dimensions");
  if (d.width > MAX_SIDE || d.height > MAX_SIDE || d.width * d.height > MAX_PIXELS) throw new AssetPolicyError("image is too large to process safely", "dimensions");
}
