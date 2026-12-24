import { NextResponse, type NextRequest } from "next/server";
import { buildCsp, generateNonce } from "@/lib/security/csp";
import { decideHostRoute, tenantRewritePath } from "@/lib/tenant/routing";
import { normalizeHost } from "@/lib/tenant/resolver";
import { tenantResolver } from "@/lib/tenant";
import { lookupActiveDomain } from "@/lib/tenant/secondary";
import { platformAlias } from "@/lib/tenant/aliases";
import { canonicalUrl, normalizePlatformPath } from "@/lib/seo/platform";
import { isKnownCaseCanonicalizablePath } from "@/lib/seo/registry";
import { isMatchingIndexNowKeyFile } from "@/lib/seo/indexnow";
import { INVITE_COOKIE, inviteCookieOptions, isInviteToken } from "@/lib/auth/invite";

const UNKNOWN = "/__unknown_host"; // intentionally has no route -> clean 404
const NON_K12_PATH = `/${"colleges"}`;

function xRobotsTagForPath(pathname: string, isApi: boolean): string | null {
  if (isApi) return "noindex, nofollow";
  const p = normalizePlatformPath(pathname).toLowerCase();
  if (p === "/demo" || p.startsWith("/demo/")) return "noindex, follow";
  const noindexPrefixes = ["/portal", "/hq", "/dashboard", "/admin", "/onboarding", "/auth", "/invite"];
  if (noindexPrefixes.some((prefix) => p === prefix || p.startsWith(`${prefix}/`))) {
    return "noindex, nofollow";
  }
  const exactNoindex = [NON_K12_PATH, "/login", "/signup", "/forgot-password", "/reset-password"];
  if (exactNoindex.includes(p)) return "noindex, nofollow";
  return null;
}

export async function proxy(request: NextRequest) {
  const nonce = generateNonce();
  const csp = buildCsp(nonce, {
    isDev: process.env.NODE_ENV !== "production",
    supabaseUrl: process.env.NEXT_PUBLIC_SUPABASE_URL,
    mediaEndpoint: process.env.S3_ENDPOINT,
  });

  // Overwrite anything client-supplied so these can never be spoofed.
  const headers = new Headers(request.headers);
  headers.set("x-nonce", nonce);
  headers.set("content-security-policy", csp);
  headers.delete("x-dq-tenant-slug");
  headers.delete("x-dq-site-mount");

  const { pathname, search } = request.nextUrl;
  const isApi = pathname === "/api" || pathname.startsWith("/api/");

  const finish = (res: NextResponse) => {
    res.headers.set("Content-Security-Policy", csp);
    const robotsTag = xRobotsTagForPath(pathname, isApi);
    if (robotsTag) res.headers.set("X-Robots-Tag", robotsTag);
    return res;
  };
  const rewrite = (path: string, s = "") => {
    const url = request.nextUrl.clone();
    url.pathname = path;
    url.search = s;
    return finish(NextResponse.rewrite(url, { request: { headers } }));
  };

  // The internal tree is never reachable by URL: only the host decides the tenant.
  if (pathname === "/sites" || pathname.startsWith("/sites/")) return rewrite(UNKNOWN);

  // Liveness probe: answers on any Host (monitors often hit the origin directly) and never touches the tenant resolver.
  if (pathname === "/api/health") return finish(NextResponse.next({ request: { headers } }));

  const platformRoot = (process.env.PLATFORM_ROOT_DOMAIN ?? "dronaiq.in").toLowerCase();
  let route;
  try {
    route = await decideHostRoute(request.headers.get("host"), {
      resolve: (h) => tenantResolver.resolve(h),
      platformRoot,
      secondary: lookupActiveDomain,
      pathAndQuery: `${pathname}${search}`,
      extraPlatformHosts: process.env.PLATFORM_EXTRA_HOSTS?.split(",").map((s) => s.trim()).filter(Boolean),
    });
  } catch {
    return finish(new NextResponse("Service temporarily unavailable", { status: 503, headers: { "Cache-Control": "no-store" } }));
  }

  if (route.kind === "platform") {
    const reqHost = normalizeHost(request.headers.get("host"));
    const forwardedProto = request.headers.get("x-forwarded-proto")?.split(",")[0]?.trim().toLowerCase();

    // Enforce single canonical HTTPS non-www origin and lowercase registered paths on web requests.
    if (!isApi && reqHost && reqHost !== "localhost") {
      if (reqHost === `www.${platformRoot}` || (forwardedProto === "http" && reqHost === platformRoot)) {
        const targetPath =
          pathname !== pathname.toLowerCase() && isKnownCaseCanonicalizablePath(pathname.toLowerCase())
            ? normalizePlatformPath(pathname.toLowerCase())
            : pathname;
        const target = new URL(`${targetPath}${search}`, canonicalUrl("/"));
        return finish(NextResponse.redirect(target, 308));
      }
      if (pathname !== pathname.toLowerCase() && isKnownCaseCanonicalizablePath(pathname.toLowerCase())) {
        const target = new URL(`${normalizePlatformPath(pathname.toLowerCase())}${search}`, canonicalUrl("/"));
        return finish(NextResponse.redirect(target, 308));
      }
    }

    // Serve IndexNow verification key file strictly on the canonical platform host root.
    const indexNowKey = isMatchingIndexNowKeyFile(pathname, process.env.INDEXNOW_KEY);
    if (indexNowKey) {
      return finish(
        new NextResponse(indexNowKey, {
          status: 200,
          headers: {
            "Content-Type": "text/plain; charset=utf-8",
            "Cache-Control": "public, max-age=3600",
            "X-Content-Type-Options": "nosniff",
          },
        }),
      );
    }

    // an invitation link: remember the token (httpOnly, 7 days) so sign-up, email confirmation or Google still return to it
    if (pathname === "/invite") {
      const t = request.nextUrl.searchParams.get("token");
      if (isInviteToken(t)) {
        const res = finish(NextResponse.next({ request: { headers } }));
        res.cookies.set(INVITE_COOKIE, t, inviteCookieOptions(forwardedProto === "https" || request.nextUrl.protocol === "https:"));
        return res;
      }
    }

    // A school's website on the platform host: /s/<slug>/... (wildcard subdomains are not available on this hosting).
    // The page still checks that the school exists and is not suspended; API calls never go through this mount.
    const mount = /^\/s\/([a-z0-9][a-z0-9-]{1,61}[a-z0-9])(\/.*)?$/.exec(pathname);
    if (mount) {
      const slug = mount[1] as string, rest = mount[2] ?? "/";
      if (rest.startsWith("/api/") || rest.startsWith("/_next/")) return rewrite(UNKNOWN);
      headers.set("x-dq-tenant-slug", slug);
      headers.set("x-dq-site-mount", `/s/${slug}`);
      return rewrite(tenantRewritePath(slug, rest), search);
    }

    const alias = platformAlias(pathname, search);
    if (alias?.kind === "redirect") {
      return finish(NextResponse.redirect(new URL(alias.to, canonicalUrl("/")), 308));
    }
    if (alias?.kind === "rewrite") return rewrite(alias.to, search);
    return finish(NextResponse.next({ request: { headers } }));
  }
  if (route.kind === "not_found") return rewrite(UNKNOWN);
  if (route.kind === "redirect") return finish(NextResponse.redirect(route.to, 308));

  // Tenant host. API routes resolve the tenant from Host themselves and are not rewritten.
  if (pathname.startsWith("/api/")) return finish(NextResponse.next({ request: { headers } }));
  headers.set("x-dq-tenant-slug", route.slug);
  return rewrite(tenantRewritePath(route.slug, pathname), search);
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|icon.png|brand/|fonts/|photos/|downloads/).*)"],
};
