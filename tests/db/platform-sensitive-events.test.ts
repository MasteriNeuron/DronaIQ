/**
 * Platform hardening, P0: safeguarding, medical, welfare, counselling and support events never reach an external webhook (M30) or a workflow trigger (M29).
 * Mocked receivers only; synthetic data.
 */
import { beforeAll, describe, expect, it, vi } from "vitest";
import { randomBytes } from "node:crypto";
import type { PGlite } from "@electric-sql/pglite";
import { createDb } from "./harness";
import { pgliteRpc } from "./rpcAdapter";
import { seedMulticampus, T, U } from "./multicampus-fixture";
import { call, type Rpc } from "@/lib/db/rpc";

vi.mock("server-only", () => ({}));
import { createIntegrationsService } from "@/lib/modules/integrations/service";
import { type Keyring } from "@/lib/modules/integrations/crypto";
import { publicResolver } from "@/lib/modules/integrations/mocks";

let db: PGlite, rpc: Rpc;
const A = T.A;
const ring: Keyring = { current: { id: "k1", key: randomBytes(32) } };
const x = { tenantId: A, userId: U.pA };
const q = async <R = Record<string, unknown>>(sql: string) => (await db.query<R>(sql)).rows;
const emit = (type: string, payload: Record<string, unknown>) => db.query(`select public.emit_domain_event($1, $2, $3::jsonb, $4)`, [A, type, JSON.stringify(payload), `sens-${type}-${Math.random()}`]);

beforeAll(async () => { db = await createDb(); rpc = pgliteRpc(db); await seedMulticampus(db); }, 600_000);

describe("the family list", () => {
  it("names exactly the sensitive families and nothing else", async () => {
    const t = async (s: string) => (await q<{ r: boolean }>(`select private.sensitive_event_type('${s}') r`))[0]!.r;
    for (const s of ["safeguarding.submitted", "safeguarding.breakglass", "medical.visit.logged", "welfare.case.opened", "counselling.session.held", "support.plan.shared"]) expect(await t(s)).toBe(true);
    for (const s of ["fee.payment.received", "helpdesk.ticket.updated", "wf.step.done", "safeguardingx.y", "supportive.note", "attendance.marked"]) expect(await t(s)).toBe(false);
  });
});

describe("M30 webhooks", () => {
  async function connect() {
    const svc = createIntegrationsService(rpc, { resolve: publicResolver, ring: () => ring });
    const c = await svc.createConnection(x, { provider_key: "generic_webhook_out", environment: "sandbox", label: "Sensitive hook" });
    await svc.setCredential(x, c.id as string, { kind: "webhook_secret", secret: "whsec_receiver_0001" });
    await svc.setCredential(x, c.id as string, { kind: "api_key", secret: "unused-key-0001" });
    await db.query(`update public.int_connections set status = 'active', last_test_ok = true where id = '${c.id}'`);
    return { svc, id: c.id as string };
  }
  it("a subscription naming a sensitive type, or a sensitive wildcard, is refused", async () => {
    const { svc, id } = await connect();
    for (const ev of ["safeguarding.submitted", "safeguarding.*", "medical.*", "support.plan.shared"]) {
      await expect(svc.createSubscription(x, id, { name: "Leak", target_url: "https://hooks.example.test/in", event_types: [ev], payload_fields: [] })).rejects.toThrow();
    }
    const ok = await svc.createSubscription(x, id, { name: "Fine", target_url: "https://hooks.example.test/in", event_types: ["fee.payment.received"], payload_fields: [] });
    expect(ok.id).toBeTruthy();
  });
  it("a subscription that predates the rule still receives nothing sensitive, and still receives ordinary events", async () => {
    const { svc, id } = await connect().catch(async () => { await db.query(`update public.int_connections set status = 'deactivated' where provider_key = 'generic_webhook_out'`); return connect(); });
    const s = await svc.createSubscription(x, id, { name: "Old", target_url: "https://hooks.example.test/in", event_types: ["deliver.ok"], payload_fields: ["case_id", "amount"] });
    await db.exec(`alter table public.int_subscriptions disable trigger int_subscription_sensitive_guard`);
    await db.query(`update public.int_subscriptions set event_types = '{safeguarding.*,deliver.ok}' where id = '${s.id}'`);
    await db.exec(`alter table public.int_subscriptions enable trigger int_subscription_sensitive_guard`);
    await emit("safeguarding.submitted", { case_id: "11111111-1111-4111-8111-111111111111" });
    await emit("deliver.ok", { amount: 5 });
    await call(rpc, "int_ingest_events_v1", {});
    const rows = await q<{ event_type: string }>(`select event_type from public.int_deliveries where subscription_id = '${s.id}'`);
    expect(rows.map((r) => r.event_type)).toEqual(["deliver.ok"]);
  });
});

describe("M29 workflows", () => {
  const ins = (eventType: string, type = "event") => db.query(`insert into public.wf_versions (tenant_id, definition_id, version, spec, spec_hash, run_as_user)
    values ('${A}', '00000000-0000-4000-8000-00000000d0d0', 1, '${JSON.stringify({ trigger: { type, event_type: eventType }, steps: {} })}'::jsonb, 'h', '${U.pA}')`);
  it("a version that triggers on a sensitive event is refused before anything else is checked; an ordinary one is not stopped by the rule", async () => {
    for (const e of ["safeguarding.submitted", "safeguarding.*", "medical.*"]) await expect(ins(e)).rejects.toThrow(/cannot be triggered by a safeguarding/);
    await expect(ins("safeguarding.submitted", "record_status")).rejects.toThrow(/cannot be triggered by a safeguarding/);
    await expect(ins("fee.payment.received")).rejects.not.toThrow(/cannot be triggered by a safeguarding/);
  });
});
