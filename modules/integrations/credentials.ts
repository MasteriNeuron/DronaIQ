import { call, type Rpc } from "@/lib/db/rpc";
import type { PluginKey } from "@/lib/plugins/keys";
import { deriveCredential } from "@/lib/security/integrationKeys";

export interface CredentialDeps { db: Rpc; requirePlugin: (tenantId: string, plugin: PluginKey) => Promise<unknown>; masterSecret: string | undefined }
export interface Issued { id: string; credential: string }

/** Creates machine identities and returns the credential. Show it to the school admin ONCE; it can always be re-derived by a super admin, rotated, or revoked. */
export function createIntegrationAdmin({ db, requirePlugin, masterSecret }: CredentialDeps) {
  return {
    async registerTallyConnector(a: { tenantId: string; name: string; actor?: string }): Promise<Issued> {
      await requirePlugin(a.tenantId, "tally_connector");
      const id = await call<string>(db, "tally_connector_create", { p_tenant_id: a.tenantId, p_name: a.name, p_actor: a.actor ?? null });
      return { id, credential: deriveCredential(masterSecret, "tally", a.tenantId, id, 1) };
    },
    async registerAdmsDevice(a: { tenantId: string; serial: string; name: string; actor?: string }): Promise<Issued> {
      await requirePlugin(a.tenantId, "attendance_adms");
      const id = await call<string>(db, "adms_device_register", { p_tenant_id: a.tenantId, p_serial: a.serial, p_name: a.name, p_actor: a.actor ?? null });
      return { id, credential: deriveCredential(masterSecret, "adms", a.tenantId, id, 1) };
    },
    async createGpsPartner(a: { tenantId: string; name: string; provider?: string; actor?: string }): Promise<Issued> {
      await requirePlugin(a.tenantId, "transport_compliance");
      const id = await call<string>(db, "transport_partner_create", { p_tenant_id: a.tenantId, p_name: a.name, p_provider: a.provider ?? "oem", p_actor: a.actor ?? null });
      return { id, credential: deriveCredential(masterSecret, "gps", a.tenantId, id, 1) };
    },
  };
}
