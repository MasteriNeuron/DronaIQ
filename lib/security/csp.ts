/** Builds the per-request, nonce-based Content-Security-Policy. */
export function buildCsp(nonce: string, opts: { isDev?: boolean; supabaseUrl?: string } = {}): string {
  const connect = ["'self'"];
  if (opts.supabaseUrl) {
    try {
      const u = new URL(opts.supabaseUrl);
      connect.push(u.origin, `wss://${u.host}`);
    } catch {
      /* ignore malformed URL */
    }
  }
  const directives: Record<string, string[]> = {
    "default-src": ["'self'"],
    "script-src": ["'self'", `'nonce-${nonce}'`, "'strict-dynamic'", ...(opts.isDev ? ["'unsafe-eval'"] : [])],
    "style-src": ["'self'", ...(opts.isDev ? ["'unsafe-inline'"] : [`'nonce-${nonce}'`])],
    "img-src": ["'self'", "data:", "blob:", "https://res.cloudinary.com"],
    "font-src": ["'self'", "data:"],
    "connect-src": [...connect, "https://api.razorpay.com", "https://lumberjack.razorpay.com"],
    // Razorpay Checkout runs in a frame from these two origins; nothing else may be framed
    "frame-src": ["https://api.razorpay.com", "https://checkout.razorpay.com"],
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
