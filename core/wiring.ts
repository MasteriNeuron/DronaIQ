import "server-only";
import { createPublicCache, buildSiteEventHandlers, withSubmissionReceipt } from "@/lib/modules/site-publishing/events";
import { revalidatePath } from "next/cache";
import { buildAssetEventHandlers } from "@/lib/modules/site-assets/events";
import { createS3StoragePort } from "@/lib/modules/site-assets/storage";
import { getMediaProvider } from "@/lib/storage/mediaProvider";
import { createAdminClient } from "@/lib/supabase/admin";
import { requirePlugin } from "@/lib/entitlements";
import type { Rpc } from "@/lib/db/rpc";
import { createDispatcher } from "@/core/notifications/dispatcher";
import { createTokenVault, parseKeyring } from "@/modules/integrations/whatsapp/crypto";
import { createWhatsAppProvider } from "@/modules/integrations/whatsapp/provider";
import { rateCardFromEnv } from "@/modules/integrations/whatsapp/rates";
import { createFeeService } from "@/modules/fee-recovery/service";
import { createVaultService } from "@/modules/dpdp-vault/service";
import { createCrmService } from "@/modules/admission-crm/service";
import { buildHandlers } from "@/core/events/handlers";
import { createPaymentCapturedAccountingHandler } from "@/lib/modules/finance/payment-captured-event";
import { cutoverFromEnv, ledgerHandlers } from "@/lib/modules/finance/fee-ledger-events";
import { supabaseLedgerReaders } from "@/lib/modules/finance/fee-ledger-readers";
import { buildCommsEventHandlers } from "@/lib/modules/comms/platform/events";

/** Composition root for the Phase 4 server modules. Everything is built lazily so importing it never needs secrets. */
export const adminDb = () => createAdminClient() as unknown as Rpc;

export function getDispatcher() {
  const db = adminDb();
  const secret = process.env.NOTIFICATION_HASH_SECRET ?? process.env.AUDIT_IP_HASH_SECRET ?? "";
  const vault = createTokenVault(parseKeyring(process.env.WHATSAPP_TOKEN_KEYS));
  return createDispatcher({
    db, hashSecret: secret, requirePlugin, rates: rateCardFromEnv(process.env.WHATSAPP_RATES_JSON),
    providers: { whatsapp: createWhatsAppProvider({ db, vault }) },
  });
}

export const getFeeService = () => createFeeService({ db: adminDb(), requirePlugin });
export const getVaultService = () => createVaultService({ db: adminDb(), requirePlugin });
export const getCrmService = () => createCrmService({ db: adminDb(), requirePlugin });

export function getEventHandlers() {
  const client = createAdminClient();
  const db = client as unknown as Rpc;
  const crm = createCrmService({ db, requirePlugin });
  const { notify } = getDispatcher();
  const base = buildHandlers({ db, notify, captureLead: (t, e) => crm.captureFromEvent(t, e) });
  const tenantRow = async (tenantId: string) => {
    const { data } = await client.from("tenants").select("slug, custom_domain, custom_domain_verified_at").eq("id", tenantId).maybeSingle();
    return data as { slug: string; custom_domain: string | null; custom_domain_verified_at: string | null } | null;
  };
  const cfZone = process.env.CLOUDFLARE_ZONE_ID, cfToken = process.env.CLOUDFLARE_API_TOKEN;
  const publicCache = createPublicCache({
    revalidatePath,
    publicHosts: async (tenantId) => { const t = await tenantRow(tenantId); return t?.custom_domain && t.custom_domain_verified_at ? [t.custom_domain] : []; },
    cloudflare: cfZone && cfToken ? { zoneId: cfZone, token: cfToken } : undefined,
  });
  return {
    ...base,
    ...buildCommsEventHandlers(db),
    "admission.lead.created": withSubmissionReceipt(db, base["admission.lead.created"]!),
    ...buildSiteEventHandlers(publicCache, async (tenantId) => (await tenantRow(tenantId))?.slug ?? null),
    ...buildAssetEventHandlers({
      db, cache: publicCache, tenantSlug: async (tenantId) => (await tenantRow(tenantId))?.slug ?? null,
      storage: () => createS3StoragePort(getMediaProvider()),
      purgeAsset: cfZone && cfToken && process.env.S3_PUBLIC_BASE_URL ? async (key) => {
        const res = await fetch(`https://api.cloudflare.com/client/v4/zones/${cfZone}/purge_cache`, { method: "POST", headers: { Authorization: `Bearer ${cfToken}`, "Content-Type": "application/json" }, body: JSON.stringify({ files: [`${process.env.S3_PUBLIC_BASE_URL!.replace(/\/$/, "")}/${key}`] }) });
        if (!res.ok) throw new Error(`cdn purge failed (${res.status})`);
      } : undefined,
    }),
    ...ledgerHandlers(db, supabaseLedgerReaders(client), base, cutoverFromEnv(process.env.FEE_OFFICE_POSTING)),
    "payment.captured": createPaymentCapturedAccountingHandler(db, async (tenantId, orderId) => {
      const { data, error } = await client.from("payment_gateway_orders")
        .select("id, student_id, amount_paise, status, fee_payment_id, captured_at")
        .eq("tenant_id", tenantId)
        .eq("id", orderId)
        .maybeSingle();
      if (error) throw new Error("captured fee order lookup failed");
      return data;
    }),
  };
}

// ---- Phase 5: local campus bridges ------------------------------------------------------------------------------------------
import { supabaseTenantStore } from "@/lib/tenant/store";
import { hashIp } from "@/lib/audit/log";
import { getClientIp } from "@/lib/security/rateLimiter";
import { createAdmsHandler, type AdmsOp } from "@/modules/attendance-adms/handler";
import { createGpsHandler } from "@/modules/transport/gpsHandler";
import { createTallyHandler } from "@/modules/tally/handler";
import { createIntegrationAdmin } from "@/modules/integrations/credentials";

const ipSecret = () => process.env.AUDIT_IP_HASH_SECRET ?? "";
const master = () => process.env.INTEGRATION_KEY_SECRET;
const findTenant = async (slug: string) => { const t = await supabaseTenantStore.findTenantBySlug(slug); return t ? { id: t.id, status: t.status } : null; };

let adms: ReturnType<typeof createAdmsHandler> | undefined;
let gps: ReturnType<typeof createGpsHandler> | undefined;
let tally: ReturnType<typeof createTallyHandler> | undefined;

/** Handlers are singletons so their in-memory rate limiters persist across requests within one server instance. */
export function getAdmsHandler() {
  return (adms ??= createAdmsHandler({ db: adminDb(), findTenantBySlug: findTenant, requirePlugin, masterSecret: master(), hashIp: (ip) => hashIp(ip, ipSecret()) }));
}
export function getGpsHandler() { return (gps ??= createGpsHandler({ db: adminDb(), findTenantBySlug: findTenant, requirePlugin, masterSecret: master() })); }
export function getTallyHandler() { return (tally ??= createTallyHandler({ db: adminDb(), requirePlugin, masterSecret: master() })); }
export const getIntegrationAdmin = () => createIntegrationAdmin({ db: adminDb(), requirePlugin, masterSecret: master() });

export async function runAdms(request: Request, tenantSlug: string, op: AdmsOp): Promise<Response> {
  const raw = request.method === "POST" ? await request.text() : "";
  const r = await getAdmsHandler()({ method: request.method, op, tenantSlug, url: new URL(request.url), headers: request.headers, rawBody: raw, ip: getClientIp(request.headers) });
  return new Response(r.body, { status: r.status, headers: r.headers });
}

// ---- Phase 6: school admin ---------------------------------------------------------------------------------------------------
import { createAdminData } from "@/modules/admin/data";
import { createAdminCommands } from "@/modules/admin/commands";

/** Reads are bound to the tenant from the verified admin session; there is no API to read another school. */
export const getAdminData = (tenantId: string) => createAdminData(adminDb(), tenantId);
export const getAdminCommands = () => createAdminCommands({
  db: adminDb(), fees: getFeeService(), crm: getCrmService(), dpdp: getVaultService(), masterSecret: master(),
  tokenVault: () => createTokenVault(parseKeyring(process.env.WHATSAPP_TOKEN_KEYS)),
});
