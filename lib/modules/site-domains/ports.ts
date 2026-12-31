import { resolveTxt, resolveCname, resolve4 } from "node:dns/promises";

/** What the platform can observe about a name. `null` means "could not be determined" and never counts as a pass. */
export interface DnsPort {
  txt(name: string): Promise<string[] | null>;
  routesToPlatform(host: string): Promise<boolean | null>;
}
export type TlsObservation = { state: "issued"; expiresAt: string } | { state: "pending" } | { state: "failed"; error: string } | { state: "expired" } | { state: "unavailable" };
/** Certificate issuance and status. The platform does not hold a certificate provider of its own: an adapter is supplied at deployment. */
export interface TlsPort { status(host: string): Promise<TlsObservation> }

/** Fail closed: with no provider wired, no domain can ever become active. */
export const unavailableTls: TlsPort = { status: async () => ({ state: "unavailable" }) };

/**
 * Real DNS over the system resolver. The routing target comes from the environment (names only here):
 * DOMAIN_CNAME_TARGET (a host name) and/or DOMAIN_A_RECORDS (comma-separated addresses). With neither set, routing is undeterminable.
 */
export function createSystemDns(env: { cname?: string; addresses?: string[] }): DnsPort {
  const cname = env.cname?.toLowerCase().replace(/\.$/, "");
  const addrs = new Set(env.addresses ?? []);
  return {
    async txt(name) {
      try { return (await resolveTxt(name)).map((parts) => parts.join("")); }
      catch (e) { return (e as { code?: string }).code === "ENODATA" || (e as { code?: string }).code === "ENOTFOUND" ? [] : null; }
    },
    async routesToPlatform(host) {
      if (!cname && addrs.size === 0) return null;
      try {
        if (cname) {
          const c = await resolveCname(host).catch(() => [] as string[]);
          if (c.some((x) => x.toLowerCase().replace(/\.$/, "") === cname)) return true;
        }
        if (addrs.size) return (await resolve4(host)).some((a) => addrs.has(a));
        return false;
      } catch (e) { return (e as { code?: string }).code === "ENODATA" || (e as { code?: string }).code === "ENOTFOUND" ? false : null; }
    },
  };
}
