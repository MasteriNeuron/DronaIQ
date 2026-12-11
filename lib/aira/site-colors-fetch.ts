import "server-only";
import { lookup } from "node:dns";
import { request } from "node:https";
import { isIP } from "node:net";
import { analyseSiteColors, cssFromHtml } from "./site-colors";
import type { SiteColors } from "./theme";

/**
 * Fetches a school's public website to read its colours. Guarded against server-side request forgery:
 * https on port 443 only, every DNS answer is checked at connect time (no private, loopback, link-local or metadata
 * addresses, so a rebinding answer cannot slip in between check and connect), 5 s timeouts, 600 KB per response,
 * at most 3 same-site stylesheets, at most 3 redirects, each re-checked.
 */
const MAX_BYTES = 600_000, TIMEOUT_MS = 5000;

export function isPublicAddress(ip: string): boolean {
  if (isIP(ip) === 4) {
    const [a, b] = ip.split(".").map(Number) as [number, number];
    return !(a === 0 || a === 10 || a === 127 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31)
      || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224 || (a === 198 && (b === 18 || b === 19)));
  }
  const v = ip.toLowerCase();
  if (v.startsWith("::ffff:")) return isPublicAddress(v.slice(7));
  return !(v === "::" || v === "::1" || v.startsWith("fc") || v.startsWith("fd") || v.startsWith("fe80") || v.startsWith("ff"));
}

export function checkUrl(raw: string): URL {
  const u = new URL(raw);
  if (u.protocol !== "https:" || (u.port && u.port !== "443") || u.username || u.password) throw new Error("only plain https URLs");
  if (isIP(u.hostname) || !u.hostname.includes(".") || /\.(local|internal|localhost)$/i.test(u.hostname)) throw new Error("not a public host name");
  return u;
}

function get(url: URL, redirects = 0): Promise<{ body: string; finalUrl: URL }> {
  return new Promise((resolve, reject) => {
    const req = request(url, {
      method: "GET", timeout: TIMEOUT_MS,
      headers: { "user-agent": "DronaIQ-ThemeReader/1.0 (+https://dronaiq.in)", accept: "text/html,text/css" },
      lookup: (host, opts, cb) => lookup(host, { all: true }, (err, addrs) => {
        if (err) return cb(err, "", 4);
        const list = addrs as { address: string; family: number }[];
        const bad = list.find((a) => !isPublicAddress(a.address));
        if (bad || !list.length) return cb(new Error("blocked address"), "", 4);
        const first = list[0]!;
        // Node passes `all: true` for happy-eyeballs; answer in the same shape it asked for
        if ((opts as { all?: boolean }).all) return (cb as unknown as (e: null, a: typeof list) => void)(null, list);
        cb(null, first.address, first.family);
      }),
    }, (res) => {
      const status = res.statusCode ?? 0;
      if (status >= 300 && status < 400 && res.headers.location) {
        res.resume();
        if (redirects >= 3) return reject(new Error("too many redirects"));
        try { return resolve(get(checkUrl(new URL(res.headers.location, url).toString()), redirects + 1)); } catch (e) { return reject(e); }
      }
      if (status !== 200) { res.resume(); return reject(new Error(`status ${status}`)); }
      let size = 0; const chunks: Buffer[] = [];
      res.on("data", (c: Buffer) => { size += c.length; if (size > MAX_BYTES) { req.destroy(); return; } chunks.push(c); });
      res.on("end", () => resolve({ body: Buffer.concat(chunks).toString("utf8"), finalUrl: url }));
      res.on("error", reject);
    });
    req.on("timeout", () => req.destroy(new Error("timeout")));
    req.on("error", reject);
    req.end();
  });
}

export async function readWebsiteColors(raw: string): Promise<SiteColors & { source: string }> {
  const { body, finalUrl } = await get(checkUrl(raw));
  const page = cssFromHtml(body);
  const sheets = page.stylesheets
    .map((h) => { try { return new URL(h, finalUrl); } catch { return null; } })
    .filter((u): u is URL => !!u && u.protocol === "https:" && u.hostname.endsWith(finalUrl.hostname.replace(/^www\./, "")))
    .slice(0, 3);
  const css = await Promise.all(sheets.map((u) => get(u).then((r) => r.body).catch(() => "")));
  return { ...analyseSiteColors({ css: [page.css, ...css].join("\n"), themeColor: page.themeColor }), source: finalUrl.origin };
}
