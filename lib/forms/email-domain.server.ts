import "server-only";
import { resolveMx, resolve4 } from "node:dns/promises";
import { checkEmail, type EmailCheck } from "./email";

/**
 * Server half of the email check: can the domain receive mail at all? Well-known providers skip the lookup. Any other
 * domain (a school's own, such as dpsagra.edu.in) needs mail servers (MX), or at least an address record, the fallback
 * mail delivery uses. A slow or failing DNS server never blocks a real person: on a timeout the address is accepted.
 */
const TTL_MS = 6 * 60 * 60_000;
const TIMEOUT_MS = 2500;
const cache = new Map<string, { ok: boolean; at: number }>();

function withTimeout<T>(p: Promise<T>): Promise<T | "timeout"> {
  return Promise.race([p, new Promise<"timeout">((r) => setTimeout(() => r("timeout"), TIMEOUT_MS))]);
}

const NO_DOMAIN = new Set(["ENOTFOUND", "ENODATA", "ESERVFAIL", "EBADNAME", "ENONAME"]);

export async function domainReceivesMail(domain: string): Promise<boolean> {
  const hit = cache.get(domain);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.ok;
  let ok = true;
  try {
    const mx = await withTimeout(resolveMx(domain));
    if (mx === "timeout") return true; // not cached: try again next time
    ok = mx.some((r) => r.exchange && r.exchange !== "."); // a lone "null MX" (RFC 7505) says the domain takes no mail
  } catch (e) {
    const code = (e as { code?: string }).code ?? "";
    if (!NO_DOMAIN.has(code)) return true; // network trouble on our side: do not block
    try {
      const a = await withTimeout(resolve4(domain));
      ok = a !== "timeout" && a.length > 0;
    } catch {
      ok = false;
    }
  }
  if (cache.size > 5000) cache.clear();
  cache.set(domain, { ok, at: Date.now() });
  return ok;
}

/** checkEmail plus the domain lookup. Use this in every server action and API route that accepts an email. */
export async function checkEmailServer(raw: unknown): Promise<EmailCheck> {
  const c = checkEmail(raw);
  if (!c.ok || c.known) return c;
  if (!(await domainReceivesMail(c.domain))) return { ok: false, error: `${c.domain} can't receive email. Check the spelling, or use another address.` };
  return c;
}
