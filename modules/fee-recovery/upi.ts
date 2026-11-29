const VPA = /^[a-zA-Z0-9._-]{2,64}@[a-zA-Z]{2,32}$/;

/** paise -> "1234.50" using integer maths only. */
export const paiseToRupeeString = (paise: number): string => {
  if (!Number.isSafeInteger(paise) || paise <= 0) throw new RangeError("amount must be a positive integer of paise");
  return `${Math.floor(paise / 100)}.${String(paise % 100).padStart(2, "0")}`;
};

/** Dynamic Bharat UPI intent / QR payload. `tr` carries our collect-request reference so the webhook can be matched. */
export function buildUpiUri(o: { vpa: string; payeeName: string; amountPaise: number; reference: string; note?: string }): string {
  if (!VPA.test(o.vpa)) throw new Error("invalid UPI VPA");
  if (!/^[A-Z0-9]{8,35}$/.test(o.reference)) throw new Error("invalid reference");
  const q = new URLSearchParams({ pa: o.vpa, pn: o.payeeName.slice(0, 60), am: paiseToRupeeString(o.amountPaise), tr: o.reference, cu: "INR" });
  if (o.note) q.set("tn", o.note.slice(0, 40));
  return `upi://pay?${q.toString().replace(/\+/g, "%20")}`;
}
