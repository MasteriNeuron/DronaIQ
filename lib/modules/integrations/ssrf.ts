import { lookup } from "node:dns/promises";
import { isIP } from "node:net";

/**
 * Outbound address protection. Every call M30 makes for a school goes through here: https only, no address literals, no private,
 * loopback, link-local, metadata or carrier-grade ranges (checked again after the name is resolved, for every address returned),
 * the host must be on the provider's allowlist for that environment, no redirects are followed, one time limit, and a size cap on
 * the reply. A name that resolves differently between this check and the connection (rebinding) is a known residual; the
 * deployment's egress firewall is the second layer (see the final report).
 */
export class UnsafeUrlError extends Error { constructor(public reason: string) { super(`unsafe address: ${reason}`); this.name = "UnsafeUrlError"; } }

export function isPrivateAddress(ip: string): boolean {
  const v = isIP(ip);
  if (v === 4) {
    const [a, b] = ip.split(".").map(Number) as [number, number];
    return a === 0 || a === 10 || a === 127 || (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 192 && b === 0) || (a === 198 && (b === 18 || b === 19)) || a >= 224;
  }
  if (v === 6) {
    const x = ip.toLowerCase();
    if (x === "::" || x === "::1") return true;
    const mapped = x.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/); if (mapped) return isPrivateAddress(mapped[1]!);
    return x.startsWith("fe8") || x.startsWith("fe9") || x.startsWith("fea") || x.startsWith("feb") || x.startsWith("fc") || x.startsWith("fd") || x.startsWith("ff") || x.startsWith("64:ff9b");
  }
  return true;
}
export type Resolver = (host: string) => Promise<string[]>;
const defaultResolver: Resolver = async (h) => (await lookup(h, { all: true })).map((r) => r.address);

const hostAllowed = (host: string, allowed: readonly string[]) => allowed.some((a) => (a.startsWith("*.") ? host.endsWith(a.slice(1)) && host.length > a.length - 1 : host === a));

/** Checks one address. Returns the parsed URL; throws UnsafeUrlError with a short reason that is safe to show. */
export async function assertSafeUrl(raw: string, o: { allowedHosts?: readonly string[]; resolve?: Resolver } = {}): Promise<URL> {
  let u: URL;
  try { u = new URL(raw); } catch { throw new UnsafeUrlError("not a valid address"); }
  if (u.protocol !== "https:") throw new UnsafeUrlError("only https is allowed");
  if (u.username || u.password) throw new UnsafeUrlError("no credentials in the address");
  if (u.port && u.port !== "443") throw new UnsafeUrlError("only the standard port is allowed");
  const host = u.hostname.replace(/^\[|\]$/g, "").toLowerCase();
  if (isIP(host)) throw new UnsafeUrlError("an IP address is not allowed");
  if (!host.includes(".") || /(^|\.)(localhost|local|internal|localdomain|home|lan)$/.test(host)) throw new UnsafeUrlError("a local name is not allowed");
  if (o.allowedHosts && !hostAllowed(host, o.allowedHosts)) throw new UnsafeUrlError("this host is not allowed for this provider");
  const addrs = await (o.resolve ?? defaultResolver)(host).catch(() => { throw new UnsafeUrlError("the name could not be resolved"); });
  if (!addrs.length) throw new UnsafeUrlError("the name could not be resolved");
  if (addrs.some(isPrivateAddress)) throw new UnsafeUrlError("the name points to a private address");
  return u;
}

export class ProviderTimeoutError extends Error { constructor() { super("the provider did not answer in time"); this.name = "ProviderTimeoutError"; } }
export class ResponseTooLargeError extends Error { constructor() { super("the provider reply is too large"); this.name = "ResponseTooLargeError"; } }
export interface SafeResponse { status: number; headers: Headers; body: string }
export interface SafeFetchOptions { method?: string; headers?: Record<string, string>; body?: string; timeoutMs?: number; maxBytes?: number; allowedHosts?: readonly string[]; resolve?: Resolver; fetchImpl?: typeof fetch }

export async function safeFetch(url: string, o: SafeFetchOptions = {}): Promise<SafeResponse> {
  const u = await assertSafeUrl(url, { allowedHosts: o.allowedHosts, resolve: o.resolve });
  const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), o.timeoutMs ?? 10_000);
  try {
    const res = await (o.fetchImpl ?? fetch)(u.toString(), { method: o.method ?? "GET", headers: o.headers, body: o.body, redirect: "manual", signal: ctl.signal, cache: "no-store" });
    const cap = o.maxBytes ?? 256 * 1024;
    const len = Number(res.headers.get("content-length") ?? 0);
    if (len > cap) { await res.body?.cancel().catch(() => {}); throw new ResponseTooLargeError(); }
    let body = "";
    if (res.body) {
      const reader = res.body.getReader(), dec = new TextDecoder(); let n = 0;
      for (;;) { const { done, value } = await reader.read(); if (done) break; n += value.byteLength; if (n > cap) { await reader.cancel().catch(() => {}); throw new ResponseTooLargeError(); } body += dec.decode(value, { stream: true }); }
    }
    return { status: res.status, headers: res.headers, body };
  } catch (e) {
    if (e instanceof ResponseTooLargeError || e instanceof UnsafeUrlError) throw e;
    if (ctl.signal.aborted || (e instanceof Error && e.name === "AbortError")) throw new ProviderTimeoutError();
    throw e;
  } finally { clearTimeout(timer); }
}
