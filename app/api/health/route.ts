export const dynamic = "force-dynamic";

const headers = { "Cache-Control": "no-store, max-age=0", "Content-Type": "application/json; charset=utf-8" };

/**
 * Liveness only: proves the Node.js server is up and answering. It deliberately touches no database, secret, environment
 * variable or version string, so an anonymous caller (or an uptime monitor) learns nothing about the deployment.
 */
export function GET() {
  return new Response(JSON.stringify({ status: "ok", timestamp: new Date().toISOString() }), { status: 200, headers });
}

export function HEAD() {
  return new Response(null, { status: 200, headers });
}
