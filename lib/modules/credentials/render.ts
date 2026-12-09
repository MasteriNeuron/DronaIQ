import bwipjs from "bwip-js/node";
import { qrSvg } from "@/lib/admin/qr";

/** Code 128 SVG for laser scanners and punch machines. Server-side, no client JS. */
export function code128Svg(code: string, heightMm = 10, withText = true): string {
  return bwipjs.toSVG({ bcid: "code128", text: code, height: heightMm, includetext: withText, textxalign: "center", scale: 2 });
}

/** QR SVG for phone cameras. It holds the public verify URL. */
export function verifyQrSvg(url: string): string {
  return qrSvg(url, 3);
}
