export interface EnvSafetyCheckResult {
  ok: boolean;
  reason?: string;
}

const DEFAULT_LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "::1", "[::1]"]);
const DEFAULT_ALLOWED_EMAIL_DOMAINS = ["synth.dronaiq.local", "qa.local", "example.invalid"];

const FORBIDDEN_HOST_SUFFIXES = [
  ["dronaiq", "in"].join("."),
  ["dronaiq", "com"].join("."),
  ["supabase", "co"].join("."),
  ["vercel", "app"].join("."),
];

function parseCsvSet(raw: string | undefined): Set<string> {
  if (!raw) return new Set();
  return new Set(
    raw
      .split(",")
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean),
  );
}

/**
 * Hard safety guard: blocks any production or non-allowlisted target URL before Playwright
 * or seed scripts touch the network. Only localhost/loopback or hosts explicitly listed in
 * QA_ALLOWED_HOSTS are permitted, and known production suffixes are always rejected.
 */
export function validateQaTargetUrl(rawUrl: string, env: Record<string, string | undefined> = process.env): EnvSafetyCheckResult {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return { ok: false, reason: `Invalid QA target URL: "${rawUrl}"` };
  }

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return { ok: false, reason: `Unsupported protocol "${parsed.protocol}" for QA target.` };
  }

  const host = parsed.hostname.toLowerCase();

  for (const suffix of FORBIDDEN_HOST_SUFFIXES) {
    if (host === suffix || host.endsWith(`.${suffix}`)) {
      return {
        ok: false,
        reason: `SAFETY BLOCK: Target host "${host}" matches forbidden production/hosted domain "*.${suffix}". Only local or explicitly isolated non-production hosts are allowed.`,
      };
    }
  }

  if (DEFAULT_LOCAL_HOSTS.has(host)) {
    return { ok: true };
  }

  const allowlist = parseCsvSet(env.QA_ALLOWED_HOSTS);
  if (allowlist.has(host)) {
    return { ok: true };
  }

  return {
    ok: false,
    reason: `SAFETY BLOCK: Target host "${host}" is neither localhost nor listed in QA_ALLOWED_HOSTS.`,
  };
}

/**
 * Hard credential allowlist: refuses any email outside QA_ALLOWED_EMAIL_DOMAINS
 * (default: synth.dronaiq.local, qa.local, example.invalid).
 */
export function validateQaCredentialEmail(email: string, env: Record<string, string | undefined> = process.env): EnvSafetyCheckResult {
  const trimmed = email.trim().toLowerCase();
  const at = trimmed.lastIndexOf("@");
  if (at <= 0 || at === trimmed.length - 1) {
    return { ok: false, reason: `Invalid QA email format: "${email}"` };
  }
  const domain = trimmed.slice(at + 1);

  for (const suffix of FORBIDDEN_HOST_SUFFIXES) {
    if (domain === suffix || domain.endsWith(`.${suffix}`)) {
      return {
        ok: false,
        reason: `SAFETY BLOCK: Credential "${email}" uses forbidden production domain "${domain}". Use synthetic QA identities only.`,
      };
    }
  }

  const configured = parseCsvSet(env.QA_ALLOWED_EMAIL_DOMAINS);
  const allowedDomains = configured.size > 0 ? configured : new Set(DEFAULT_ALLOWED_EMAIL_DOMAINS);
  if (!allowedDomains.has(domain)) {
    return {
      ok: false,
      reason: `SAFETY BLOCK: Credential domain "${domain}" is not in QA_ALLOWED_EMAIL_DOMAINS (${[...allowedDomains].join(", ")}).`,
    };
  }

  return { ok: true };
}

export function assertSafeQaTargetUrl(rawUrl: string, env: Record<string, string | undefined> = process.env): void {
  const check = validateQaTargetUrl(rawUrl, env);
  if (!check.ok) throw new Error(check.reason);
}

export function assertSafeQaCredentialEmail(email: string, env: Record<string, string | undefined> = process.env): void {
  const check = validateQaCredentialEmail(email, env);
  if (!check.ok) throw new Error(check.reason);
}
