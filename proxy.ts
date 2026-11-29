import { NextResponse, type NextRequest } from "next/server";
import { buildCsp, generateNonce } from "@/lib/security/csp";
import { decideHostRoute, tenantRewritePath } from "@/lib/tenant/routing";
import { tenantResolver } from "@/lib/tenant";
import { platformAlias } from "@/lib/tenant/aliases";

const UNKNOWN = "/__unknown_host"; // intentionally has no route -> clean 404

export async function proxy(request: NextRequest) {
  const nonce = generateNonce();
  const csp = buildCsp(nonce, {
    isDev: process.env.NODE_ENV !== "production",
    supabaseUrl: process.env.NEXT_PUBLIC_SUPABASE_URL,
  });

  // Overwrite anything client-supplied so these can never be spoofed.
  const headers = new Headers(request.headers);
  headers.set("x-nonce", nonce);
  headers.set("content-security-policy", csp);
  headers.delete("x-dq-tenant-slug");

  const finish = (res: NextResponse) => {
    res.headers.set("Content-Security-Policy", csp);
    return res;
  };
  const rewrite = (path: string, search = "") => {
    const url = request.nextUrl.clone();
    url.pathname = path;
    url.search = search;
    return finish(NextResponse.rewrite(url, { request: { headers } }));
  };

  const { pathname, search } = request.nextUrl;
  // The internal tree is never reachable by URL: only the host decides the tenant.
  if (pathname === "/sites" || pathname.startsWith("/sites/")) return rewrite(UNKNOWN);

  // Liveness probe: answers on any Host (monitors often hit the origin directly) and never touches the tenant resolver.
  if (pathname === "/api/health") return finish(NextResponse.next({ request: { headers } }));

  let route;
  try {
    route = await decideHostRoute(request.headers.get("host"), {
      resolve: (h) => tenantResolver.resolve(h),
      platformRoot: process.env.PLATFORM_ROOT_DOMAIN,
      extraPlatformHosts: process.env.PLATFORM_EXTRA_HOSTS?.split(",").map((s) => s.trim()).filter(Boolean),
    });
  } catch {
    return finish(new NextResponse("Service temporarily unavailable", { status: 503, headers: { "Cache-Control": "no-store" } }));
  }

  if (route.kind === "platform") {
    const alias = platformAlias(pathname, search);
    if (alias?.kind === "redirect") {
      const to = new URL(alias.to, request.url);
      return finish(NextResponse.redirect(to, 308));
    }
    if (alias?.kind === "rewrite") return rewrite(alias.to, search);
    return finish(NextResponse.next({ request: { headers } }));
  }
  if (route.kind === "not_found") return rewrite(UNKNOWN);

  // Tenant host. API routes resolve the tenant from Host themselves and are not rewritten.
  if (pathname.startsWith("/api/")) return finish(NextResponse.next({ request: { headers } }));
  headers.set("x-dq-tenant-slug", route.slug);
  return rewrite(tenantRewritePath(route.slug, pathname), search);
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|icon.png|brand/|fonts/|photos/|downloads/).*)"],
};
