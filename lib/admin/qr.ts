import qrcode from "qrcode-generator";

/** Server-side SVG QR (no client JS). Input is a UPI intent URI built by the fee service. */
export function qrSvg(data: string, cellSize = 4): string {
  const qr = qrcode(0, "M");
  qr.addData(data);
  qr.make();
  return qr.createSvgTag({ cellSize, margin: 2, scalable: true });
}
