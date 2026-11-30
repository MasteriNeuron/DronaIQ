import { createHmac } from "node:crypto";

/**
 * Single authoritative platform origin configuration and canonical URL builder.
 * Every server component, metadata generator, sitemap, robots file, JSON-LD graph,
 * and IndexNow submitter reads from here so origins never drift across surfaces.
 */

export const PLATFORM_DOMAIN = "dronaiq.in";
export const CANONICAL_PRODUCTION_ORIGIN = `https://${PLATFORM_DOMAIN}`;
export const DEFAULT_DEMO_ORIGIN = `https://demo-cbse.${PLATFORM_DOMAIN}`;

export interface OriginValidationOptions {
  /** Allow http:// or localhost origins during local development / isolated tests only. */
  allowDevOrigins?: boolean;
}

const LOCAL_HOST_RE = /^(localhost|127\.0\.0\.1|0\.0\.0\.0|::1|\[::1\]|.*\.local|.*\.localhost|.*\.internal)$/i;

function isPrivateOrLocalHostname(hostname: string): boolean {
  if (LOCAL_HOST_RE.test(hostname)) return true;
  if (/^10\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(hostname)) return true;
  if (/^192\.168\.\d{1,3}\.\d{1,3}$/.test(hostname)) return true;
  const m172 = /^172\.(\d{1,3})\.\d{1,3}\.\d{1,3}$/.exec(hostname);
  if (m172 && Number(m172[1]) >= 16 && Number(m172[1]) <= 31) return true;
  return false;
}

function validateOrigin(
  raw: string | undefined,
  label: string,
  fallback: string,
  expectedHostCheck: (hostname: string) => boolean,
  opts: OriginValidationOptions = {},
): string {
  const allowDev = opts.allowDevOrigins ?? process.env.NODE_ENV !== "production";
  const candidate = raw?.trim();
  if (!candidate) return fallback;

  let parsed: URL;
  try {
    parsed = new URL(candidate);
  } catch {
    throw new Error(`Invalid ${label}: "${candidate}" is not a valid URL.`);
  }

  if (parsed.username || parsed.password) {
    throw new Error(`Invalid ${label}: embedded credentials are not allowed.`);
  }
  if (parsed.pathname !== "/" || parsed.search || parsed.hash) {
    throw new Error(`Invalid ${label}: must be a bare origin without path, query, or hash ("${candidate}").`);
  }

  const host = parsed.hostname.toLowerCase();

  if (!allowDev) {
    if (parsed.protocol !== "https:") {
      throw new Error(`Invalid production ${label}: HTTPS is required ("${candidate}").`);
    }
    if (host.startsWith("www.")) {
      throw new Error(`Invalid production ${label}: www subdomain is rejected; use canonical non-www origin ("${candidate}").`);
    }
    if (isPrivateOrLocalHostname(host)) {
      throw new Error(`Invalid production ${label}: local or private network origins are not allowed ("${candidate}").`);
    }
    if (!expectedHostCheck(host)) {
      throw new Error(`Invalid production ${label}: unexpected host "${host}".`);
    }
    if (parsed.port) {
      throw new Error(`Invalid production ${label}: custom port is not allowed in canonical production origin ("${candidate}").`);
    }
  } else if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error(`Invalid ${label}: protocol must be http: or https: ("${candidate}").`);
  }

  return `${parsed.protocol}//${parsed.host.toLowerCase()}`;
}

export function resolveCanonicalSiteUrl(raw: string | undefined = process.env.NEXT_PUBLIC_PLATFORM_URL, opts?: OriginValidationOptions): string {
  return validateOrigin(raw, "NEXT_PUBLIC_PLATFORM_URL", CANONICAL_PRODUCTION_ORIGIN, (host) => host === PLATFORM_DOMAIN, opts);
}

export function resolveDemoSiteUrl(raw: string | undefined = process.env.NEXT_PUBLIC_DEMO_URL, opts?: OriginValidationOptions): string {
  return validateOrigin(
    raw,
    "NEXT_PUBLIC_DEMO_URL",
    DEFAULT_DEMO_ORIGIN,
    (host) => host === `demo-cbse.${PLATFORM_DOMAIN}` || host.endsWith(`.${PLATFORM_DOMAIN}`),
    opts,
  );
}

/**
 * Validated canonical platform origin (without trailing slash, e.g. "https://dronaiq.in").
 */
export const SITE_URL = resolveCanonicalSiteUrl();
export const DEMO_URL = resolveDemoSiteUrl();

/** Normalizes a route path under the platform trailing-slash policy (no trailing slash except "/"). */
export function normalizePlatformPath(path: string): string {
  const withoutHashOrQuery = (path.split(/[?#]/)[0] ?? "/").trim();
  const ensuredLeading = withoutHashOrQuery.startsWith("/") ? withoutHashOrQuery : `/${withoutHashOrQuery}`;
  const collapsed = ensuredLeading.replace(/\/{2,}/g, "/");
  if (collapsed.length > 1) return collapsed.replace(/\/+$/, "");
  return "/";
}

/**
 * Builds an absolute canonical URL matching Next.js App Router's resolved `<link rel="canonical">`.
 * Root "/" resolves to `SITE_URL` without a trailing slash; subpaths resolve to `${SITE_URL}${normalizedPath}`.
 */
export function canonicalUrl(path: string, origin = SITE_URL): string {
  const normalizedOrigin = origin.replace(/\/+$/, "");
  const normalizedPath = normalizePlatformPath(path);
  return normalizedPath === "/" ? normalizedOrigin : `${normalizedOrigin}${normalizedPath}`;
}

export function hmacEqualHex(a: string, b: string): boolean {
  const left = createHmac("sha256", "dronaiq-seo").update(a, "utf8").digest();
  const right = createHmac("sha256", "dronaiq-seo").update(b, "utf8").digest();
  return left.equals(right);
}
