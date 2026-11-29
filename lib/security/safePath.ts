/**
 * True only for same-origin, absolute-path redirects ("/dashboard?x=1").
 * Rejects protocol-relative ("//evil.com"), backslash tricks, schemes,
 * control characters and percent-encoded variants of all of those.
 */
export function isSafeInternalPath(input: unknown): boolean {
  if (typeof input !== "string" || input.length === 0 || input.length > 2048) return false;

  let decoded = input;
  for (let i = 0; i < 3; i++) {
    let next: string;
    try {
      next = decodeURIComponent(decoded);
    } catch {
      return false;
    }
    if (next === decoded) break;
    decoded = next;
  }

  for (const candidate of [input, decoded]) {
    if (!candidate.startsWith("/")) return false;
    if (candidate.startsWith("//") || candidate.startsWith("/\\")) return false;
    if (candidate.includes("\\")) return false;
    if (/[\u0000-\u001f\u007f]/.test(candidate)) return false;
  }

  try {
    const base = "http://internal.invalid";
    return new URL(input, base).origin === base;
  } catch {
    return false;
  }
}

export function safeRedirectTarget(input: unknown, fallback = "/"): string {
  return isSafeInternalPath(input) ? (input as string) : fallback;
}
