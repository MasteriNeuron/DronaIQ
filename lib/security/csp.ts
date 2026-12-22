/**
 * The only inline style attributes allowed: the two that next/image writes on every image ("color:transparent", and the
 * absolute-fill box for `fill` images). Without them production blocks those styles and `fill` images lose their
 * layout. Matched by exact hash ('unsafe-hashes'), so no other inline style can run.
 */
export const NEXT_IMAGE_STYLE_HASHES = [
  "'sha256-zlqnbDt84zf1iSefLU/ImC54isoprH/MRiVZGskwexk='", // color:transparent
  "'sha256-ZDrxqUOB4m/L0JWL/+gS52g1CRH0l/qwMhjTw5Z/Fsc='", // position:absolute;height:100%;width:100%;left:0;top:0;right:0;bottom:0;color:transparent
] as const;

/** Builds the per-request, nonce-based Content-Security-Policy. */
export function buildCsp(nonce: string, opts: { isDev?: boolean; supabaseUrl?: string; mediaEndpoint?: string } = {}): string {
  const connect = ["'self'"];
  if (opts.supabaseUrl) {
    try {
      const u = new URL(opts.supabaseUrl);
      connect.push(u.origin, `wss://${u.host}`);
    } catch {
      /* ignore malformed URL */
    }
  }
  // Private files (card photos) are read and uploaded straight from the school storage host with short-lived signed links.
  // Only that one origin is added, to img-src and connect-src, and only when storage is configured.
  const media: string[] = [];
  if (opts.mediaEndpoint) {
    try { const u = new URL(opts.mediaEndpoint); if (u.protocol === "https:") media.push(u.origin); } catch { /* ignore malformed URL */ }
  }
  const directives: Record<string, string[]> = {
    "default-src": ["'self'"],
    "script-src": ["'self'", `'nonce-${nonce}'`, "'strict-dynamic'", ...(opts.isDev ? ["'unsafe-eval'"] : [])],
    "style-src": ["'self'", ...(opts.isDev ? ["'unsafe-inline'"] : [`'nonce-${nonce}'`, "'unsafe-hashes'", ...NEXT_IMAGE_STYLE_HASHES])],
    ...(opts.isDev ? {} : { "style-src-attr": ["'unsafe-hashes'", ...NEXT_IMAGE_STYLE_HASHES] }),
    "img-src": ["'self'", "data:", "blob:", "https://res.cloudinary.com", ...media],
    "font-src": ["'self'", "data:"],
    "connect-src": [...connect, ...media, "https://api.razorpay.com", "https://lumberjack.razorpay.com"],
    // Razorpay Checkout runs in a frame from these two origins; the school website's contact section embeds a map from
    // Google's keyless /maps path (exact path only). Nothing else may be framed.
    "frame-src": ["https://api.razorpay.com", "https://checkout.razorpay.com", "https://www.google.com/maps"],
    // With strict-dynamic, script-src ignores 'self', so the push service worker (/sw.js) needs its own explicit allowance.
    "worker-src": ["'self'"],
    "base-uri": ["'self'"],
    "object-src": ["'none'"],
    "frame-ancestors": ["'none'"],
    "form-action": ["'self'"],
  };
  const parts = Object.entries(directives).map(([k, v]) => `${k} ${v.join(" ")}`);
  if (!opts.isDev) parts.push("upgrade-insecure-requests");
  return parts.join("; ");
}

export function generateNonce(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s);
}
