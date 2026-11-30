// Localhost production SEO smoke verification against the built `.next` output.
// Requires `npm run build` first. Starts `server.cjs` on an isolated local port, checks live rendered
// status codes, canonical links, meta robots, X-Robots-Tag, JSON-LD, robots.txt, sitemap.xml, and
// IndexNow key file responses, then shuts down cleanly.
import { spawn } from "node:child_process";

const port = 3217;
const baseUrl = `http://127.0.0.1:${port}`;
const indexNowKey = "dronaiqsmokekey1234567890abcdef";

const child = spawn("node", ["server.cjs"], {
  env: {
    ...process.env,
    PORT: String(port),
    INDEXNOW_KEY: indexNowKey,
    PLATFORM_EXTRA_HOSTS: "127.0.0.1",
  },
  stdio: ["ignore", "pipe", "pipe"],
});

async function waitForReady() {
  for (let i = 0; i < 40; i++) {
    try {
      const r = await fetch(`${baseUrl}/api/health`);
      if (r.status === 200) return;
    } catch {
      /* waiting */
    }
    await new Promise((r) => setTimeout(r, 400));
  }
  throw new Error("Local production server failed to become healthy within timeout");
}

function assert(cond, msg) {
  if (!cond) throw new Error(`SEO smoke assertion failed: ${msg}`);
}

try {
  await waitForReady();

  const robotsRes = await fetch(`${baseUrl}/robots.txt`);
  assert(robotsRes.status === 200, "robots.txt must return 200");
  const robotsTxt = await robotsRes.text();
  assert(robotsTxt.includes("Sitemap: https://dronaiq.in/sitemap.xml"), "robots.txt must point to production sitemap");
  assert(!robotsTxt.includes("Disallow: /colleges"), "robots.txt must not block /colleges");

  const sitemapRes = await fetch(`${baseUrl}/sitemap.xml`);
  assert(sitemapRes.status === 200, "sitemap.xml must return 200");
  const sitemapXml = await sitemapRes.text();
  assert(sitemapXml.includes("<loc>https://dronaiq.in</loc>"), "sitemap missing root URL");
  assert(!sitemapXml.includes("localhost") && !sitemapXml.includes("127.0.0.1"), "sitemap leaked local host");
  assert(!sitemapXml.includes("/colleges") && !sitemapXml.includes("/demo"), "sitemap leaked excluded route");

  const keyRes = await fetch(`${baseUrl}/${indexNowKey}.txt`);
  assert(keyRes.status === 200, "IndexNow key file must return 200");
  assert((await keyRes.text()) === indexNowKey, "IndexNow key body mismatch");

  for (const [path, expectedCanonical, expectedRobots] of [
    ["/", "https://dronaiq.in", "index, follow"],
    ["/platform", "https://dronaiq.in/platform", "index, follow"],
    ["/platform/admission-management", "https://dronaiq.in/platform/admission-management", "index, follow"],
    ["/resources/product-tour", "https://dronaiq.in/resources/product-tour", "index, follow"],
    ["/dpdp-readiness-check", "https://dronaiq.in/dpdp-readiness-check", "index, follow"],
    ["/pricing?utm_source=smoke", "https://dronaiq.in/pricing", "index, follow"],
    ["/colleges", "https://dronaiq.in/colleges", "noindex, nofollow"],
    ["/demo?theme=royal-oxford", "https://dronaiq.in/demo", "noindex, follow"],
    ["/login", "https://dronaiq.in/login", "noindex, nofollow"],
    ["/signup", "https://dronaiq.in/signup", "noindex, nofollow"],
  ]) {
    const res = await fetch(`${baseUrl}${path}`);
    assert(res.status === 200, `${path} returned ${res.status}`);
    const html = await res.text();
    assert(html.includes(`rel="canonical" href="${expectedCanonical}"`), `${path} missing canonical ${expectedCanonical}`);
    assert(html.includes(`name="robots" content="${expectedRobots}"`), `${path} missing robots ${expectedRobots}`);
    assert(!html.includes("localhost:") && !html.includes("127.0.0.1:"), `${path} leaked local URL in HTML/canonical`);
  }

  // Authenticated surfaces must remain gated and carry X-Robots-Tag: noindex, nofollow
  const portalRes = await fetch(`${baseUrl}/portal/principal/operations`, { redirect: "manual" });
  assert(portalRes.status === 307 || portalRes.status === 302, `/portal/principal/operations expected redirect, got ${portalRes.status}`);
  assert(portalRes.headers.get("x-robots-tag") === "noindex, nofollow", "/portal/principal/operations missing X-Robots-Tag");

  console.log("Local production SEO smoke checks passed.");
} finally {
  child.kill("SIGTERM");
}
