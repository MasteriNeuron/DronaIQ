import { createAdminClient } from "@/lib/supabase/admin";
import type { Rpc } from "@/lib/db/rpc";
import { createSiteDomainsService } from "./service";
import { createSystemDns, unavailableTls, type TlsPort } from "./ports";

/** Certificate adapter hook: a deployment installs one with `installTlsPort`; until then the fail-closed adapter is used. */
let tls: TlsPort = unavailableTls;
export const installTlsPort = (p: TlsPort) => { tls = p; };

export const domainsService = () =>
  createSiteDomainsService(createAdminClient() as unknown as Rpc, {
    dns: createSystemDns({ cname: process.env.DOMAIN_CNAME_TARGET, addresses: process.env.DOMAIN_A_RECORDS?.split(",").map((s) => s.trim()).filter(Boolean) }),
    tls,
  });
