/** Subdomains a buyer may never claim. `demo-cbse` stays routable at host level, so this list is onboarding-only. */
export const ONBOARDING_RESERVED_SLUGS: readonly string[] = [
  "www", "app", "admin", "hq", "api", "mail", "demo-cbse", "demo", "support", "billing",
  "auth", "static", "assets", "cdn", "login", "signup", "dashboard", "onboarding", "status", "help", "docs", "blog", "pricing", "ftp", "smtp",
];

export type SlugCheck = { ok: true; slug: string } | { ok: false; reason: "invalid" | "reserved" };

export const slugify = (s: string) => s.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40);

export function checkSlug(input: string): SlugCheck {
  const slug = input.trim().toLowerCase();
  if (ONBOARDING_RESERVED_SLUGS.includes(slug)) return { ok: false, reason: "reserved" };
  if (!/^[a-z0-9](?:[a-z0-9-]{1,38}[a-z0-9])$/.test(slug) || slug.includes("--")) return { ok: false, reason: "invalid" };
  return { ok: true, slug };
}
