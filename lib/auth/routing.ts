import { isSafeInternalPath } from "@/lib/security/safePath";

export interface RoleFacts { isPlatformAdmin: boolean; hasSchool: boolean }

/** Canonical public prefix for the school workspace (internally served from /admin). */
const toDashboard = (p: string) => (p === "/admin" ? "/dashboard" : p.replace(/^\/admin\//, "/dashboard/"));

/** A safe `next` that is allowed for a school user: /dashboard/* (legacy /admin/* is mapped) or a role portal under /portal/*. Never the auth pages. */
export function schoolNext(next: unknown): string | null {
  if (typeof next !== "string" || !isSafeInternalPath(next)) return null;
  const p = next.startsWith("/admin") ? toDashboard(next) : next;
  const inPortal = p === "/portal" || p.startsWith("/portal/") || p.startsWith("/portal?");
  if (!(p === "/dashboard" || p.startsWith("/dashboard/") || p.startsWith("/dashboard?") || inPortal)) return null;
  if (/^\/dashboard\/login/.test(p)) return null;
  let d = p;
  try { for (let i = 0; i < 3; i++) d = decodeURIComponent(d); } catch { return null; }
  const segs = d.split(/[?#]/)[0]!.split("/").slice(1);
  if (segs.some((x, i) => x === "." || x === ".." || (x === "" && i < segs.length - 1))) return null;
  return p;
}

/**
 * Where a freshly signed-in user lands.
 * Platform admin → /hq. School user with a tenant → /dashboard (or a safe next). New buyer without a tenant → /onboarding.
 * A platform admin never gets sent to a school workspace by a `next` parameter.
 */
export function postLoginDestination(f: RoleFacts, next?: unknown): string {
  if (f.isPlatformAdmin) return "/hq";
  if (f.hasSchool) return schoolNext(next) ?? "/dashboard";
  return "/onboarding";
}
