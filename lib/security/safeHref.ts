import { isSafeInternalPath } from "./safePath";

/** Allows internal paths, https URLs, mailto: and tel: only. Blocks javascript:, data:, protocol-relative, etc. */
export function safeHref(input: unknown, fallback = "#"): string {
  if (typeof input !== "string") return fallback;
  const v = input.trim();
  if (isSafeInternalPath(v)) return v;
  if (v.startsWith("#") && /^#[\w-]*$/.test(v)) return v;
  if (/^mailto:[^\s<>"']+$/i.test(v) || /^tel:\+?[\d\s-]{5,20}$/i.test(v)) return v;
  try {
    const u = new URL(v);
    if (u.protocol === "https:") return u.toString();
  } catch {
    /* fall through */
  }
  return fallback;
}

/** wa.me click-to-chat link. Indian 10-digit numbers get the 91 prefix. */
export function whatsappLink(number: unknown, text?: string): string | null {
  if (typeof number !== "string") return null;
  let digits = number.replace(/[^\d]/g, "");
  if (digits.length === 10) digits = `91${digits}`;
  if (digits.length < 11 || digits.length > 15) return null;
  return `https://wa.me/${digits}${text ? `?text=${encodeURIComponent(text)}` : ""}`;
}
