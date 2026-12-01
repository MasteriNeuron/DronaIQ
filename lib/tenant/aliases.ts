import { schoolNext } from "@/lib/auth/routing";

export type PlatformAlias = { kind: "rewrite"; to: string } | { kind: "redirect"; to: string } | null;

/**
 * Public URLs on the platform host. The school workspace lives in the internal /admin tree, but its public face is
 * /dashboard/*: /dashboard/* is rewritten to /admin/*, and a direct /admin/* request is redirected to /dashboard/*.
 * /admin/login and /dashboard/login collapse into the single /login page.
 */
export function platformAlias(pathname: string, search: string): PlatformAlias {
  const p = pathname.length > 1 ? pathname.replace(/\/+$/, "") : pathname;
  if (p === "/admin/login" || p === "/dashboard/login") {
    const params = new URLSearchParams(search);
    const next = schoolNext(params.get("next"));
    const out = new URLSearchParams();
    if (next && next !== "/dashboard") out.set("next", next);
    const err = params.get("error");
    if (err) out.set("error", err);
    const q = out.toString();
    return { kind: "redirect", to: q ? `/login?${q}` : "/login" };
  }
  // the full FAQ lives at /faq; the older resources page points there
  if (p === "/resources/faqs") return { kind: "redirect", to: "/faq" };
  if (p === "/admin" || p.startsWith("/admin/")) return { kind: "redirect", to: `/dashboard${p.slice("/admin".length)}${search}` };
  if (p === "/dashboard" || p.startsWith("/dashboard/")) return { kind: "rewrite", to: `/admin${p.slice("/dashboard".length)}` };
  return null;
}
