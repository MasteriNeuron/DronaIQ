import { canonicalUrl, hmacEqualHex, PLATFORM_DOMAIN, resolveCanonicalSiteUrl, SITE_URL } from "./platform";
import { isIndexablePlatformUrl } from "./registry";

export const INDEXNOW_ENDPOINT = "https://api.indexnow.org/indexnow";
export const INDEXNOW_MAX_URLS_PER_BATCH = 10_000;
const INDEXNOW_KEY_RE = /^[A-Za-z0-9-]{8,128}$/;

export class IndexNowValidationError extends Error {
  readonly invalidUrls: readonly { input: string; reason: string }[];

  constructor(message: string, invalidUrls: readonly { input: string; reason: string }[] = []) {
    super(message);
    this.name = "IndexNowValidationError";
    this.invalidUrls = invalidUrls;
  }
}

export class IndexNowConfigurationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "IndexNowConfigurationError";
  }
}

/** Validates an IndexNow verification key against the official 8-128 char alphanumeric/hyphen spec. */
export function parseIndexNowKey(raw: string | undefined = process.env.INDEXNOW_KEY): string | null {
  const key = raw?.trim();
  if (!key || !INDEXNOW_KEY_RE.test(key)) return null;
  return key;
}

export function requireIndexNowKey(raw: string | undefined = process.env.INDEXNOW_KEY): string {
  const key = parseIndexNowKey(raw);
  if (!key) {
    throw new IndexNowConfigurationError("INDEXNOW_KEY is missing or must be 8–128 characters matching [A-Za-z0-9-].");
  }
  return key;
}

export function indexNowKeyPath(key: string): string {
  const valid = requireIndexNowKey(key);
  return `/${valid}.txt`;
}

export function indexNowKeyUrl(key: string, origin = SITE_URL): string {
  return `${origin.replace(/\/+$/, "")}${indexNowKeyPath(key)}`;
}

/** Constant-time verification that the requested path matches `/<INDEXNOW_KEY>.txt` exactly. */
export function isMatchingIndexNowKeyFile(pathname: string, configuredKey: string | undefined = process.env.INDEXNOW_KEY): string | null {
  const valid = parseIndexNowKey(configuredKey);
  if (!valid) return null;
  const expectedPath = `/${valid}.txt`;
  return hmacEqualHex(pathname, expectedPath) ? valid : null;
}

function classifyCandidateUrl(input: string, canonicalOrigin: string): { ok: true; url: string } | { ok: false; reason: string } {
  const trimmed = input.trim();
  if (!trimmed) return { ok: false, reason: "empty_url" };

  let candidate: string;
  if (trimmed.startsWith("/")) {
    if (trimmed.startsWith("//")) return { ok: false, reason: "protocol_relative_rejected" };
    if (trimmed.includes("?") || trimmed.includes("#")) return { ok: false, reason: "query_or_hash_rejected" };
    if (trimmed.length > 1 && trimmed.endsWith("/")) return { ok: false, reason: "non_canonical_trailing_slash" };
    if (trimmed !== trimmed.toLowerCase()) return { ok: false, reason: "non_canonical_case" };
    candidate = canonicalUrl(trimmed, canonicalOrigin);
  } else {
    let parsed: URL;
    try {
      parsed = new URL(trimmed);
    } catch {
      return { ok: false, reason: "malformed_url" };
    }
    if (parsed.protocol !== "https:") return { ok: false, reason: "https_required" };
    const canonicalHost = new URL(canonicalOrigin).hostname;
    if (parsed.hostname.toLowerCase() !== canonicalHost) {
      return { ok: false, reason: `unexpected_host:${parsed.hostname.toLowerCase()}` };
    }
    if (parsed.port) return { ok: false, reason: "unexpected_port" };
    if (parsed.search || parsed.hash) return { ok: false, reason: "query_or_hash_rejected" };
    if (parsed.pathname.length > 1 && parsed.pathname.endsWith("/")) return { ok: false, reason: "non_canonical_trailing_slash" };
    if (parsed.pathname !== parsed.pathname.toLowerCase()) return { ok: false, reason: "non_canonical_case" };
    candidate = parsed.pathname === "/" ? canonicalOrigin.replace(/\/+$/, "") : `${canonicalOrigin.replace(/\/+$/, "")}${parsed.pathname}`;
  }

  if (!isIndexablePlatformUrl(candidate, canonicalOrigin)) {
    return { ok: false, reason: "non_indexable_or_excluded_route" };
  }
  return { ok: true, url: candidate };
}

/**
 * Validates and deduplicates URLs for IndexNow submission.
 * Accepts canonical https://dronaiq.in URLs (or canonical relative paths resolved against it),
 * rejects localhost/staging/external hosts, rejects non-indexable/auth/portal/API routes,
 * and enforces the 10,000 URL per-request protocol limit.
 */
export function validateIndexNowUrls(inputs: readonly string[], origin = SITE_URL): string[] {
  if (!Array.isArray(inputs) || inputs.length === 0) {
    throw new IndexNowValidationError("urlList must contain at least 1 canonical public URL.");
  }

  const normalizedOrigin = origin.replace(/\/+$/, "");
  const invalid: { input: string; reason: string }[] = [];
  const unique = new Set<string>();

  for (const raw of inputs) {
    if (typeof raw !== "string") {
      invalid.push({ input: String(raw), reason: "non_string_url" });
      continue;
    }
    const res = classifyCandidateUrl(raw, normalizedOrigin);
    if (!res.ok) {
      invalid.push({ input: raw, reason: res.reason });
      continue;
    }
    unique.add(res.url);
  }

  if (invalid.length > 0) {
    const sample = invalid.slice(0, 3).map((x) => `${x.input} (${x.reason})`).join(", ");
    throw new IndexNowValidationError(`Rejected non-canonical or excluded IndexNow URL(s): ${sample}`, invalid);
  }

  if (unique.size === 0) {
    throw new IndexNowValidationError("urlList resolved to 0 valid URLs.");
  }
  if (unique.size > INDEXNOW_MAX_URLS_PER_BATCH) {
    throw new IndexNowValidationError(`urlList exceeds IndexNow batch limit of ${INDEXNOW_MAX_URLS_PER_BATCH} URLs.`);
  }

  return [...unique];
}

export interface IndexNowPayload {
  host: string;
  key: string;
  keyLocation: string;
  urlList: string[];
}

export function buildIndexNowPayload(params: {
  urls: readonly string[];
  key?: string;
  origin?: string;
}): IndexNowPayload {
  const origin = resolveCanonicalSiteUrl(params.origin ?? SITE_URL, { allowDevOrigins: false });
  const key = requireIndexNowKey(params.key);
  const urlList = validateIndexNowUrls(params.urls, origin);
  return {
    host: PLATFORM_DOMAIN,
    key,
    keyLocation: indexNowKeyUrl(key, origin),
    urlList,
  };
}

export interface IndexNowSubmissionResult {
  ok: boolean;
  /** True only when IndexNow returned 200 or 202. Receipt does not guarantee search engine indexing. */
  accepted: boolean;
  status: number;
  submittedCount: number;
  attempts: number;
  endpoint: string;
  message: string;
}

export interface SubmitIndexNowOptions {
  key?: string;
  origin?: string;
  endpoint?: string;
  maxRetries?: number;
  fetchImpl?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
  logger?: Pick<Console, "info" | "warn" | "error">;
}

const defaultSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

function retryDelayMs(res: Response | null, attempt: number): number {
  const header = res?.headers.get("retry-after");
  if (header) {
    const sec = Number.parseInt(header, 10);
    if (Number.isFinite(sec) && sec > 0) return Math.min(sec * 1000, 10_000);
  }
  return Math.min(500 * 2 ** attempt, 4_000);
}

/**
 * Server-side / deployment-time IndexNow submission helper.
 * Retries transient 429 / 5xx responses and never logs the IndexNow key.
 */
export async function submitIndexNow(urls: readonly string[], opts: SubmitIndexNowOptions = {}): Promise<IndexNowSubmissionResult> {
  const payload = buildIndexNowPayload({
    urls,
    key: opts.key,
    origin: opts.origin,
  });
  const endpoint = opts.endpoint ?? INDEXNOW_ENDPOINT;
  const fetchImpl = opts.fetchImpl ?? fetch;
  const sleep = opts.sleep ?? defaultSleep;
  const logger = opts.logger ?? console;
  const maxRetries = Math.max(0, Math.min(opts.maxRetries ?? 2, 4));

  let lastStatus = 0;
  let attempts = 0;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    attempts = attempt + 1;
    let res: Response | null = null;
    try {
      res = await fetchImpl(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json; charset=utf-8" },
        body: JSON.stringify(payload),
      });
      lastStatus = res.status;

      if (res.status === 200 || res.status === 202) {
        logger.info("[seo/indexnow] notification accepted", {
          endpoint,
          host: payload.host,
          submittedCount: payload.urlList.length,
          status: res.status,
          attempts,
        });
        return {
          ok: true,
          accepted: true,
          status: res.status,
          submittedCount: payload.urlList.length,
          attempts,
          endpoint,
          message: `IndexNow received notification (${res.status}) for ${payload.urlList.length} canonical URL(s). Notification receipt does not guarantee indexing.`,
        };
      }

      const retryable = res.status === 429 || res.status >= 500;
      if (!retryable || attempt === maxRetries) {
        logger.warn("[seo/indexnow] notification rejected", {
          endpoint,
          host: payload.host,
          submittedCount: payload.urlList.length,
          status: res.status,
          attempts,
        });
        return {
          ok: false,
          accepted: false,
          status: res.status,
          submittedCount: payload.urlList.length,
          attempts,
          endpoint,
          message: `IndexNow rejected submission with HTTP ${res.status}. Check key file reachability and batch validity.`,
        };
      }
    } catch (err) {
      lastStatus = 0;
      if (attempt === maxRetries) {
        logger.error("[seo/indexnow] submission request failed", {
          endpoint,
          host: payload.host,
          submittedCount: payload.urlList.length,
          attempts,
          error: err instanceof Error ? err.message : "unknown_error",
        });
        return {
          ok: false,
          accepted: false,
          status: 0,
          submittedCount: payload.urlList.length,
          attempts,
          endpoint,
          message: "IndexNow request failed due to a network error after retries.",
        };
      }
    }

    await sleep(retryDelayMs(res, attempt));
  }

  return {
    ok: false,
    accepted: false,
    status: lastStatus,
    submittedCount: payload.urlList.length,
    attempts,
    endpoint,
    message: `IndexNow submission did not succeed (HTTP ${lastStatus}).`,
  };
}
