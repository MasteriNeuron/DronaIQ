import type { NextConfig } from "next";

// The per-request, nonce-based CSP is set in proxy.ts (see lib/security/csp.ts).
// This static baseline is enforced in addition; browsers apply the intersection.
const baselineCsp = [
  "base-uri 'self'",
  "object-src 'none'",
  "frame-ancestors 'none'",
  "form-action 'self'",
].join("; ");

const securityHeaders = [
  { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains; preload" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  {
    key: "Permissions-Policy",
    value: "camera=(), microphone=(), geolocation=(), payment=(), usb=(), interest-cohort=()",
  },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
  { key: "Content-Security-Policy", value: baselineCsp },
];

const mediaHost = (() => {
  try { return process.env.S3_PUBLIC_BASE_URL ? new URL(process.env.S3_PUBLIC_BASE_URL) : null; } catch { return null; }
})();

const nextConfig: NextConfig = {
  images: {
    // WebP only: AVIF encoding takes several times the CPU, and the shared plan has 3 vCPU for GateIQ and DronaIQ together
    formats: ["image/webp"],
    qualities: [75, 92],
    minimumCacheTTL: 60 * 60 * 24 * 30,
    remotePatterns: mediaHost
      ? [{ protocol: mediaHost.protocol.replace(":", "") as "https" | "http", hostname: mediaHost.hostname, pathname: "/tenants/**" }]
      : [],
  },
  poweredByHeader: false,
  reactStrictMode: true,
  experimental: {
    cpus: 2,                      // limits build workers (default = detected core count)
    workerThreads: true,          // use threads instead of child processes
    webpackBuildWorker: false,    // skip the separate webpack worker process
  },
  async headers() {
    return [
      { source: "/:path*", headers: securityHeaders },
      // The gate scan page may use the phone camera; every other page keeps the camera off. A later rule for the same header key wins.
      { source: "/portal/gate", headers: [{ key: "Permissions-Policy", value: "camera=(self), microphone=(), geolocation=(), payment=(), usb=(), interest-cohort=()" }] },
    ];
  },
};

export default nextConfig;
