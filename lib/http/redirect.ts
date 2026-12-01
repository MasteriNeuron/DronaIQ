import { NextResponse } from "next/server";

/**
 * A redirect to a path on the same site, sent as a relative Location header.
 * Behind the host's reverse proxy the request URL the server sees is its internal address (http://localhost:PORT), so an
 * absolute URL built from request.url would send visitors there. A relative Location always stays on the domain the
 * visitor is using (dronaiq.in or a school's own address). Only site paths are allowed, never another site.
 */
export function redirectToPath(path: string, status: 303 | 307 | 308 = 303): NextResponse {
  const safe = path.startsWith("/") && !path.startsWith("//") && !path.startsWith("/\\") ? path : "/";
  return new NextResponse(null, { status, headers: { Location: safe, "Cache-Control": "no-store" } });
}
