import { z } from "zod";
import type { ActionResult } from "@/lib/admin/runner";
import type { AdminContext } from "@/lib/admin/access";
import type { Capability } from "@/lib/admin/roles";
import type { PluginKey } from "@/lib/plugins/keys";
import type { Actor, AdminCommands, IssuedCredential } from "./commands";

export type Run = <T>(cap: Capability, plugin: PluginKey | undefined, work: (ctx: AdminContext) => Promise<T>) => Promise<ActionResult<T>>;
export interface CredReq { method: string; headers: { get(n: string): string | null }; body: unknown }
export interface CredDeps { run: Run; commands: () => AdminCommands; allow?: (key: string) => boolean }
export interface CredRes { status: number; body: unknown; headers: Record<string, string> }

const Body = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("tally_create"), name: z.string() }),
  z.object({ kind: z.literal("tally_rotate"), id: z.string() }),
  z.object({ kind: z.literal("tally_revoke"), id: z.string() }),
  z.object({ kind: z.literal("adms_register"), serial: z.string(), name: z.string() }),
  z.object({ kind: z.literal("adms_rotate"), id: z.string() }),
  z.object({ kind: z.literal("adms_disable"), id: z.string() }),
  z.object({ kind: z.literal("adms_enable"), id: z.string() }),
  z.object({ kind: z.literal("gps_create"), name: z.string() }),
  z.object({ kind: z.literal("gps_rotate"), id: z.string() }),
  z.object({ kind: z.literal("gps_revoke"), id: z.string() }),
]);

const H = { "Cache-Control": "no-store, max-age=0", Pragma: "no-cache" };
const reply = (status: number, body: unknown): CredRes => ({ status, body, headers: H });

/** Same-origin only: a cross-site page can never trigger credential issuance, even with the admin's cookies. */
export function sameOrigin(h: { get(n: string): string | null }): boolean {
  const origin = h.get("origin"), host = h.get("host");
  if (!origin || !host) return false;
  try { return new URL(origin).host === host; } catch { return false; }
}

/**
 * The ONLY place a machine credential leaves the server. It is returned once, as a no-store JSON response to an explicit
 * same-origin POST: never in a page, an RSC payload, a log line or a server-action result.
 */
export function createCredentialHandler(deps: CredDeps) {
  return async function handle(req: CredReq): Promise<CredRes> {
    if (req.method !== "POST") return reply(405, { error: "method_not_allowed" });
    if (!sameOrigin(req.headers)) return reply(403, { error: "forbidden" });
    const parsed = Body.safeParse(req.body);
    if (!parsed.success) return reply(400, { error: "invalid_request" });
    const b = parsed.data, c = () => deps.commands();
    const go = (plugin: PluginKey, work: (cmd: AdminCommands, a: Actor) => Promise<IssuedCredential | null>) =>
      deps.run("integrations.manage", plugin, (ctx) => {
        if (deps.allow && !deps.allow(ctx.userId)) throw new Error("rate");
        return work(c(), { tenantId: ctx.tenantId, userId: ctx.userId });
      });
    let r: ActionResult<IssuedCredential | null>;
    switch (b.kind) {
      case "tally_create": r = await go("tally_connector", (m, a) => m.createTallyConnector(a, { name: b.name })); break;
      case "tally_rotate": r = await go("tally_connector", (m, a) => m.tallyConnectorAction(a, { connectorId: b.id, action: "rotate" })); break;
      case "tally_revoke": r = await go("tally_connector", (m, a) => m.tallyConnectorAction(a, { connectorId: b.id, action: "revoke" })); break;
      case "adms_register": r = await go("attendance_adms", (m, a) => m.registerAdmsDevice(a, { serial: b.serial, name: b.name })); break;
      case "adms_rotate": r = await go("attendance_adms", (m, a) => m.admsDeviceAction(a, { deviceId: b.id, action: "rotate" })); break;
      case "adms_disable": r = await go("attendance_adms", (m, a) => m.admsDeviceAction(a, { deviceId: b.id, action: "disable" })); break;
      case "adms_enable": r = await go("attendance_adms", (m, a) => m.admsDeviceAction(a, { deviceId: b.id, action: "enable" })); break;
      case "gps_create": r = await go("transport_compliance", (m, a) => m.createGpsPartner(a, { name: b.name })); break;
      case "gps_rotate": r = await go("transport_compliance", (m, a) => m.gpsPartnerAction(a, { partnerId: b.id, action: "rotate" })); break;
      case "gps_revoke": r = await go("transport_compliance", (m, a) => m.gpsPartnerAction(a, { partnerId: b.id, action: "revoke" })); break;
    }
    if (!r.ok) return reply(r.error.startsWith("Please sign in") ? 401 : 403, { error: r.error });
    return reply(200, r.data ? { credential: r.data } : { ok: true });
  };
}
